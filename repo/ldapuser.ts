import cf from "../lib/config.ts";
import { buildUserSearchFilter, escapeLdapFilterValue } from "../lib/ldap_filter.ts";
import { LdapUserType } from "../lib/types.ts";
import { Client, ResultCodeError } from "ldapts";
import { Buffer } from "node:buffer";

/**
 * Frist für einen Verbindungsschritt im Request-Pfad (#162). Sie gilt je
 * Operation (TCP-Verbindung bzw. Bind), nicht für die ganze Anfrage —
 * ein Login darf nicht minutenlang auf ein Verzeichnis warten, das nicht
 * antwortet.
 */
export const LDAP_REQUEST_TIMEOUT_MS = 5000;

/**
 * Fehler der LDAP-Suche, nach außen typisiert (#162).
 *
 * `LdapServerResponseError` ist eine Antwort des Verzeichnisses
 * (Result-Code, etwa `NO_OBJECT`/0x20): kein Netzausfall, also keine
 * Meldung „nicht erreichbar". Einzige Ausnahme ist `NO_OBJECT` auf der
 * festen Suchbasis (#177): nie eine legitime Antwort, sondern das
 * Symptom einer vom AD abgeräumten Idle-Session — genau ein Reconnect.
 * `LdapTransportError` ist ein Socket-/Verbindungsfehler.
 */
export type LdapSearchError = LdapServerResponseError | LdapTransportError;

export class LdapServerResponseError extends Error {
    readonly kind = "server" as const;
    /** Result-Code wie bei ldapts (z. B. 32 = `NO_OBJECT`). */
    readonly code: number;

    constructor(code: number, message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = "LdapServerResponseError";
        this.code = code;
    }
}

export class LdapTransportError extends Error {
    readonly kind = "transport" as const;
    /**
     * Socket-Code des Laufzeitsystems (`ENETUNREACH`, `ECONNRESET`, …),
     * `undefined`, wenn der Fehler keinen trägt (#176). Damit lässt sich
     * „kein Weg zum Verzeichnis" von einem abgerissenen Socket trennen.
     */
    readonly code?: string;

    constructor(message: string, options?: ErrorOptions & { code?: string }) {
        super(message, options);
        this.name = "LdapTransportError";
        this.code = options?.code;
    }
}

/** Result-Code, mit dem das AD eine abgeräumte Idle-Session meldet (#177). */
export const LDAP_NO_OBJECT = 32;

/**
 * Socket-Codes, die „es gibt keinen Weg zum Verzeichnis" bedeuten (#176):
 * keine Route, kein Host, kein DNS. `ECONNREFUSED` und `ECONNRESET` gehören
 * bewusst nicht dazu — dort ist der Server erreichbar bzw. war es eben noch.
 */
const MISSING_ROUTE_CODES = new Set([
    "ENETUNREACH",
    "EHOSTUNREACH",
    "ENETDOWN",
    "EHOSTDOWN",
    "ENOTFOUND",
    "EAI_AGAIN",
]);

/** Ob ein Fehler „kein Weg zum Verzeichnis" ist (#176). */
export function isMissingRouteError(error: unknown): boolean {
    const failure = toLdapSearchError(error);
    return failure.kind === "transport" && failure.code !== undefined &&
        MISSING_ROUTE_CODES.has(failure.code);
}

/**
 * Result-Code einer LDAP-Server-Antwort, `null` bei Transportfehlern.
 *
 * Geprüft am installierten `ldapts` 8.1.3: `Client.search()` wirft bei
 * einer Server-Antwort `StatusCodeParser.parse(...)`, also eine Subklasse
 * von `ResultCodeError` mit **numerischem** `code`. Für
 * `problem 2001 (NO_OBJECT)` ist das `NoSuchObjectError` mit
 * `code === 32` (0x20) und der Meldung `… Code: 0x20`. Transportfehler
 * tragen keinen numerischen `code`: Node-Socket-Fehler haben einen
 * String (`"ECONNRESET"`, `"ETIMEDOUT"`), Deno-Fehler gar keinen.
 */
export function ldapResultCode(error: unknown): number | null {
    if (error instanceof ResultCodeError) {
        return error.code;
    }
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === "number" ? code : null;
}

/** Socket-Code (`ENETUNREACH`, `ECONNRESET`, …) eines Transportfehlers. */
export function socketCode(error: unknown): string | undefined {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === "string" ? code : undefined;
}

/** Fehler der LDAP-Suche typisieren; bereits typisierte bleiben unverändert. */
export function toLdapSearchError(error: unknown): LdapSearchError {
    if (
        error instanceof LdapServerResponseError ||
        error instanceof LdapTransportError
    ) {
        return error;
    }

    const message = error instanceof Error ? error.message : String(error);
    const code = ldapResultCode(error);
    if (code !== null) {
        return new LdapServerResponseError(code, message, { cause: error });
    }
    return new LdapTransportError(message, {
        cause: error,
        code: socketCode(error),
    });
}

/**
 * Führt `attempt` aus und erlaubt bei einem **Transportfehler** oder bei
 * `NO_OBJECT` genau einen Neuversuch (#162, #177); `reconnect` baut dafür
 * den Client neu auf und muss selbst begrenzt sein.
 *
 * `NO_OBJECT` (0x20) auf der festen Suchbasis ist nie eine legitime Antwort
 * des Verzeichnisses (#177): eine lange idle stehende Session, die das AD
 * längst abgeräumt hat (`MaxConnIdleTime`, Default 15 min), antwortet mit
 * scheinbar seriösen Verzeichnisfehlern. Der Reconnect macht die Suche
 * damit selbstheilend statt den Prozess neuzustarten. Tritt `NO_OBJECT`
 * im Retry erneut auf, fliegt der Fehler unverändert weiter — dann ist es
 * ein echtes Verzeichnis-Problem und soll sichtbar bleiben.
 *
 * Andere Server-Antworten (Result-Code) werden sofort weitergereicht: sie
 * sind keine Störung der Verbindung.
 */
export async function retryOnceOnLdapError<T>(
    attempt: () => Promise<T>,
    reconnect: () => Promise<void>,
): Promise<T> {
    try {
        return await attempt();
    } catch (error) {
        const failure = toLdapSearchError(error);
        const deadSession = failure.kind === "server" &&
            failure.code === LDAP_NO_OBJECT;
        if (failure.kind === "server" && !deadSession) {
            throw failure;
        }

        console.error(
            deadSession
                ? "LDAP: NO_OBJECT auf der festen Suchbasis — tote Idle-Session, genau ein Reconnect ..."
                : isMissingRouteError(failure)
                ? `LDAP: kein Weg zum Verzeichnis (${failure.code}) — Uplink/Route prüfen, genau ein Neuversuch ...`
                : `LDAP-Transportfehler (${failure.message}), genau ein Neuversuch ...`,
        );
        try {
            await reconnect();
        } catch (reconnectError) {
            throw toLdapSearchError(reconnectError);
        }

        try {
            return await attempt();
        } catch (retryError) {
            throw toLdapSearchError(retryError);
        }
    }
}

export const LDAP_IDLE_RECYCLE_MS = 10 * 60_000;

/**
 * Verbindungsverwaltung des Service-Accounts.
 *
 * Es gibt keine Endlosschleife mehr (#162): jeder Aufruf ist **ein**
 * Versuch mit Frist. Läuft bereits ein Aufbau, warten weitere Aufrufer
 * auf denselben Versuch, statt einen zweiten zu starten.
 *
 * Idle-Recycle (#177): die Verbindung wird nach `LDAP_IDLE_RECYCLE_MS`
 * ohne Nutzung verworfen und beim nächsten Sucher neu aufgebaut — vor dem
 * AD-Abräumen (LDAP `MaxConnIdleTime`, Default 15 min), das sonst eine
 * Ghost-Session hinterlässt, die mit `NO_OBJECT` antwortet. `now` und
 * `open` sind Nähte für Tests.
 */
export class ServiceClientFactory {
    private client: Client | null;
    private connecting: Promise<Client> | null = null;
    private lastUsedAt = 0;

    constructor(
        private readonly now: () => number = Date.now,
        private readonly open: (timeoutMs: number) => Promise<Client> =
            getServiceClient,
    ) {
        this.client = null;
    }

    /** Der verbundene Client, `null` solange keiner bereitsteht. */
    tryGetClient(): Client | null {
        if (this.client) {
            this.lastUsedAt = this.now();
        }
        return this.client;
    }

    /**
     * Ob die Verbindung länger als `LDAP_IDLE_RECYCLE_MS` ungenutzt stand
     * und damit beim nächsten Zugriff zu ersetzen ist (#177).
     */
    isIdleStale(): boolean {
        return this.client !== null &&
            this.now() - this.lastUsedAt >= LDAP_IDLE_RECYCLE_MS;
    }

    /**
     * Close and cleanup LDAP client resources.
     */
    async close() {
        if (this.client) {
            try {
                await this.client.unbind();
            } catch {
                // ignore
            }
            this.client = null;
        }
    }

    /**
     * Ein Verbindungsversuch mit Frist. Ein vorhandener Client wird
     * verworfen, weil er nach einem Transportfehler nicht mehr nutzbar
     * ist.
     */
    connect(timeoutMs: number = LDAP_REQUEST_TIMEOUT_MS): Promise<Client> {
        if (!this.connecting) {
            this.connecting = this.openClient(timeoutMs).finally(() => {
                this.connecting = null;
            });
        }
        return this.connecting;
    }

    private async openClient(timeoutMs: number): Promise<Client> {
        const oldClient = this.client;
        this.client = null;

        if (oldClient) {
            // Auf einem kaputten Socket wartet `unbind()` nur bis zum
            // Timeout — es darf den Request nicht aufhalten.
            void oldClient.unbind().catch(() => {
                // ignore
            });
        }

        try {
            const client = await this.open(timeoutMs);
            this.client = client;
            this.lastUsedAt = this.now();
            return client;
        } catch (error) {
            throw toLdapSearchError(error);
        }
    }
}

export const serviceClientFactory = new ServiceClientFactory();

/**
 * Verbundener Client für die Suche; ersetzt die Verbindung vorab, wenn
 * sie die Idle-Schwelle überschritten hat (#177). Die Factory ist eine
 * Naht für Tests.
 */
export async function getOrCreateClient(
    factory: ServiceClientFactory = serviceClientFactory,
): Promise<Client> {
    if (factory.isIdleStale()) {
        console.error(
            "LDAP: Verbindung über 10 min ungenutzt — Recycle, bevor das AD sie abräumt (#177) ...",
        );
        await factory.connect(LDAP_REQUEST_TIMEOUT_MS);
    }
    return factory.tryGetClient() ??
        await factory.connect(LDAP_REQUEST_TIMEOUT_MS);
}

/**
 * Fetch an LDAP user by exact email.
 */
export async function getUserByEmail(email: string): Promise<LdapUserType | null> {
    const filter = `(mail=${escapeLdapFilterValue(email)})`;
    const results = await searchUsers(filter);
    if (results.length === 0) {
        return null;
    }
    return results[0];
}

/**
 * Search LDAP for users whose given name, surname, mail or account name
 * starts with `term` (#146). Callers must validate the minimum length.
 */
export function searchUsersByTerm(term: string): Promise<LdapUserType[]> {
    return searchUsers(buildUserSearchFilter(term));
}

/**
 * Execute an LDAP search with a raw filter string.
 *
 * Fehler werden in `retryOnceOnLdapError` behandelt (#162, #177):
 * Transportfehler und `NO_OBJECT` (tote Idle-Session) bekommen genau
 * einen begrenzten Neuversuch, alle übrigen Server-Antworten fliegen
 * typisiert weiter.
 */
export async function searchUsers(filter: string): Promise<LdapUserType[]> {
    const attributes = [
        "mail",
        "displayName",
        "givenName",
        "sn",
        "sAMAccountName",
        "physicalDeliveryOfficeName",
    ];
    const options = {
        filter,
        scope: "sub" as const,
        attributes: attributes,
    };

    return await retryOnceOnLdapError(
        async () => {
            const client = await getOrCreateClient();
            const results = await client.search(cf.SEARCH_BASE, options);
            return results.searchEntries.map(resultFromEntry);
        },
        async () => {
            // Neuer Client mit Frist; der alte wird dabei verworfen.
            await serviceClientFactory.connect(LDAP_REQUEST_TIMEOUT_MS);
        },
    );
}

/**
 * Create a bound LDAP client instance.
 */
async function getServiceClient(timeoutMs: number): Promise<Client> {
    const client = new Client({
        url: cf.SERVICE_URL,
        timeout: timeoutMs,
        connectTimeout: timeoutMs,
    });

    console.log(`INFO created serviceClient (url: ${cf.SERVICE_URL})`);

    // Bind
    await client.bind(cf.SERVICE_DN, cf.SERVICE_PW);
    console.log("bindCB: Binding has completed successfully.");

    return client;
}

/**
 * Convert raw LDAP entry to LdapUserType.
 */
// deno-lint-ignore no-explicit-any
function resultFromEntry(entry: any): LdapUserType {
    // entry.keys is accessible, but values are often buffers or strings.
    // ldapts returns values as string | string[] | Buffer | Buffer[]

    const getVal = (key: string): string => {
        const val = entry[key];
        if (Buffer.isBuffer(val)) return val.toString("utf-8");
        if (typeof val === "string") return val;
        if (Array.isArray(val)) {
             const first = val[0];
             if (Buffer.isBuffer(first)) return first.toString("utf-8");
             if (typeof first === "string") return first;
        }
        return "";
    };

    return {
        displayName: getVal("displayName"),
        givenName: getVal("givenName"),
        sn: getVal("sn"),
        mail: getVal("mail"),
        sAMAccountName: getVal("sAMAccountName"),
        physicalDeliveryOfficeName: getVal("physicalDeliveryOfficeName"),
    };
}
