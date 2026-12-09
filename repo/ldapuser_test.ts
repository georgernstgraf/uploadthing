import { assertEquals, assertRejects } from "@std/assert";
import { Client, InvalidCredentialsError, NoSuchObjectError } from "ldapts";
import {
    getOrCreateClient,
    isMissingRouteError,
    LDAP_IDLE_RECYCLE_MS,
    LDAP_NO_OBJECT,
    LdapServerResponseError,
    LdapTransportError,
    ldapResultCode,
    retryOnceOnLdapError,
    ServiceClientFactory,
    toLdapSearchError,
} from "./ldapuser.ts";

/**
 * #162: Eine Server-Antwort des AD (`NO_OBJECT`) wurde als Ausfall
 * erzählt und löste einen Reconnect aus. Diese Tests belegen die
 * Klassifizierung und den begrenzten Retry, ohne echtes LDAP: die
 * ldapts-Fehlerklassen sind echt, der Sucher ist ein Double.
 *
 * #177 hat die Bewertung von `NO_OBJECT` geändert: eine abgeräumte
 * Idle-Session antwortet damit, und genau ein Reconnect macht die Suche
 * selbstheilend — ohne dass der Prozess neugestartet werden muss.
 */

/** So sieht der Fehler aus, den das AD am 2026-10-31 geliefert hat. */
function noObjectError(): NoSuchObjectError {
    return new NoSuchObjectError(
        "0000208D: NameErr: DSID-0310020A, problem 2001 (NO_OBJECT), data 0, best match of 'DC=htl-wien5,DC=schule'",
    );
}

/** Ein reiner Socket-Fehler, wie ihn ein abgerissener Client wirft. */
function resetError(): Error {
    return Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
}

Deno.test("ldapts-Result-Code hängt als numerischer `code` am Fehler (#162)", () => {
    const noObject = noObjectError();

    // Beleg für die Annahme im Produktivcode: numerischer `code` = 32/0x20.
    assertEquals(noObject.code, 32);
    assertEquals(noObject.constructor.name, "NoSuchObjectError");
    assertEquals(noObject.message.endsWith("Code: 0x20"), true);
    assertEquals(ldapResultCode(noObject), 32);

    assertEquals(new InvalidCredentialsError().code, 49);

    // Transportfehler tragen keinen numerischen Code.
    assertEquals(ldapResultCode(resetError()), null);
    assertEquals(ldapResultCode(new Error("Connection timeout")), null);
});

Deno.test("Fehler werden in Server-Antwort und Transportfehler getrennt (#162)", () => {
    const server = toLdapSearchError(noObjectError());
    assertEquals(server.kind, "server");
    assertEquals(server instanceof LdapServerResponseError, true);
    assertEquals((server as LdapServerResponseError).code, 32);

    const transport = toLdapSearchError(resetError());
    assertEquals(transport.kind, "transport");
    assertEquals(transport instanceof LdapTransportError, true);

    // Bereits typisierte Fehler bleiben unverändert.
    assertEquals(toLdapSearchError(server), server);
    assertEquals(toLdapSearchError(transport), transport);
});

Deno.test("fehlende Route trägt ihren Socket-Code (#176)", () => {
    const failure = toLdapSearchError(
        Object.assign(new Error("connect ENETUNREACH 193.170.108.8:636"), {
            code: "ENETUNREACH",
        }),
    );

    assertEquals(failure.kind, "transport");
    assertEquals((failure as LdapTransportError).code, "ENETUNREACH");
    assertEquals(isMissingRouteError(failure), true);

    // Kein Weg zum Verzeichnis: Route, Host, DNS.
    for (const code of ["EHOSTUNREACH", "ENOTFOUND", "EAI_AGAIN"]) {
        assertEquals(
            isMissingRouteError(Object.assign(new Error(code), { code })),
            true,
            code,
        );
    }

    // Server erreichbar bzw. Verbindung weggefallen — kein Netzproblem.
    assertEquals(isMissingRouteError(resetError()), false);
    assertEquals(
        isMissingRouteError(
            Object.assign(new Error("connect ECONNREFUSED"), {
                code: "ECONNREFUSED",
            }),
        ),
        false,
    );
    assertEquals(isMissingRouteError(noObjectError()), false);
    assertEquals(isMissingRouteError(new Error("Connection timeout")), false);
});

Deno.test("NO_OBJECT bekommt genau einen Reconnect und Retry (#177)", async () => {
    let attempts = 0;
    let reconnects = 0;

    const result = await retryOnceOnLdapError(
        () => {
            attempts++;
            if (attempts === 1) {
                return Promise.reject(noObjectError());
            }
            return Promise.resolve(["treffer"]);
        },
        () => {
            reconnects++;
            return Promise.resolve();
        },
    );

    assertEquals(attempts, 2, "erster Versuch plus genau ein Retry");
    assertEquals(reconnects, 1, "genau ein Reconnect bei NO_OBJECT");
    assertEquals(result, ["treffer"]);
});

Deno.test("NO_OBJECT auch nach Reconnect wirft typisiert und ersetzt den Client trotzdem (#177)", async () => {
    let attempts = 0;
    let reconnects = 0;

    const failure = await assertRejects(
        () =>
            retryOnceOnLdapError(
                () => {
                    attempts++;
                    return Promise.reject(noObjectError());
                },
                () => {
                    reconnects++;
                    return Promise.resolve();
                },
            ),
        LdapServerResponseError,
    );

    assertEquals(attempts, 2, "kein Retry-Karussell");
    assertEquals(reconnects, 1, "der Client wurde trotzdem ersetzt");
    assertEquals(failure.code, LDAP_NO_OBJECT);
});

Deno.test("andere Server-Antworten lösen keinen Reconnect aus (#162, #177)", async () => {
    let attempts = 0;
    let reconnects = 0;

    const failure = await assertRejects(
        () =>
            retryOnceOnLdapError(
                () => {
                    attempts++;
                    return Promise.reject(new InvalidCredentialsError());
                },
                () => {
                    reconnects++;
                    return Promise.resolve();
                },
            ),
        LdapServerResponseError,
    );

    assertEquals(attempts, 1, "kein zweiter Suchversuch");
    assertEquals(reconnects, 0, "kein Reconnect bei einer Server-Antwort");
    assertEquals(failure.code, 49);
});

Deno.test("Transportfehler bekommen genau einen Neuversuch (#162)", async () => {
    let attempts = 0;
    let reconnects = 0;

    const result = await retryOnceOnLdapError(
        () => {
            attempts++;
            if (attempts === 1) {
                return Promise.reject(resetError());
            }
            return Promise.resolve(["treffer"]);
        },
        () => {
            reconnects++;
            return Promise.resolve();
        },
    );

    assertEquals(attempts, 2, "erster Versuch plus genau ein Retry");
    assertEquals(reconnects, 1);
    assertEquals(result, ["treffer"]);
});

Deno.test("zwei Transportfehler enden als typisierter Fehler (#162)", async () => {
    let attempts = 0;
    let reconnects = 0;

    const failure = await assertRejects(
        () =>
            retryOnceOnLdapError(
                () => {
                    attempts++;
                    return Promise.reject(resetError());
                },
                () => {
                    reconnects++;
                    return Promise.resolve();
                },
            ),
        LdapTransportError,
    );

    assertEquals(attempts, 2);
    assertEquals(reconnects, 1);
    assertEquals(failure.kind, "transport");
    assertEquals(failure.message.includes("ECONNRESET"), true);
});

Deno.test("gescheiterter Reconnect wird als Transportfehler gemeldet (#162)", async () => {
    const failure = await assertRejects(
        () =>
            retryOnceOnLdapError(
                () => Promise.reject(resetError()),
                () => Promise.reject(new Error("Connection timeout")),
            ),
        LdapTransportError,
    );

    assertEquals(failure.kind, "transport");
});

/** Client-Double: nur `unbind()` wird im Recycle-Pfad berührt. */
function fakeClient(label: string): Client {
    return {
        unbind: () => Promise.resolve(),
        // nur für die Test-Assertions
        label,
    } as unknown as Client;
}

Deno.test("Idle-Recycle ersetzt den Client nach Überschreiten der Schwelle (#177)", async () => {
    let now = 0;
    let opens = 0;
    const unbinds: string[] = [];
    const factory = new ServiceClientFactory(
        () => now,
        (timeoutMs) => {
            assertEquals(timeoutMs, 5000, "Reconnect mit der 5-s-Frist (#162)");
            opens++;
            const label = `client-${opens}`;
            const client = {
                unbind: () => {
                    unbinds.push(label);
                    return Promise.resolve();
                },
            } as unknown as Client;
            return Promise.resolve(client);
        },
    );

    // Frische Verbindung, erste Nutzung setzt den Idle-Zähler.
    const first = await getOrCreateClient(factory);
    assertEquals(first, factory.tryGetClient());
    assertEquals(opens, 1);
    assertEquals(factory.isIdleStale(), false);

    // Wenig Nutzung, noch unter der Schwelle: derselbe Client bleibt.
    now = LDAP_IDLE_RECYCLE_MS - 1;
    assertEquals(await getOrCreateClient(factory), first);
    assertEquals(opens, 1, "kein Recycle unter der Schwelle");

    // Jenseits der Schwelle, gemessen an der letzten Nutzung: der Client
    // wird ersetzt, der alte freigegeben.
    now = 2 * LDAP_IDLE_RECYCLE_MS - 1;
    assertEquals(factory.isIdleStale(), true);
    const second = await getOrCreateClient(factory);
    assertEquals(second !== first, true, "neuer Client nach dem Recycle");
    assertEquals(opens, 2);
    assertEquals(unbinds, ["client-1"], "alter Client wird freigegeben");

    // Der neue Client ist frisch: keine erneute Ersetzung.
    assertEquals(factory.isIdleStale(), false);
    assertEquals(await getOrCreateClient(factory), second);
    assertEquals(opens, 2);
});

Deno.test("ohne verbundenen Client greift der Idle-Recycle nicht (#177)", async () => {
    let now = 0;
    let opens = 0;
    const factory = new ServiceClientFactory(
        () => now,
        () => {
            opens++;
            return Promise.resolve(fakeClient(`client-${opens}`));
        },
    );

    assertEquals(factory.isIdleStale(), false, "kein Client, nichts stale");
    now = LDAP_IDLE_RECYCLE_MS * 10;
    assertEquals(factory.isIdleStale(), false);
    const client = await getOrCreateClient(factory);
    assertEquals(opens, 1, "genau ein Aufbau");
    assertEquals(client, factory.tryGetClient());
});
