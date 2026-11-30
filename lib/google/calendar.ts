import { classifyTitle, type ImportedEvent } from "@/lib/calendar/ical";
import { type DateKey, addDays, dateKeyInTimeZone, diffDays, timeInTimeZone } from "@/lib/domain/dates";

const BASE = "https://www.googleapis.com/calendar/v3";
const MAX_CALENDARS = 12;
const TIMEOUT = 10_000;

interface GEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
}

const clean = (s: string | undefined, max: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Converte gli eventi di Google (già espansi, una riga per ripetizione) nel formato dell'app. */
export function mapGoogleEvents(items: GEvent[], timeZone: string, idPrefix = ""): ImportedEvent[] {
  const out: ImportedEvent[] = [];
  for (const e of items) {
    if (e.status === "cancelled" || !e.start) continue;
    const eid = `${idPrefix}${e.id}`;
    const title = clean(e.summary, 140) || "Evento";
    const notes = clean(e.description, 500) || undefined;
    const kind = classifyTitle(title);
    if (e.start.date) {
      // Tutto il giorno: la data di fine è esclusiva; un evento per giorno, fino a 14.
      const last = e.end?.date ? addDays(e.end.date, -1) : e.start.date;
      const days = Math.min(Math.max(diffDays(e.start.date, last), 0), 13);
      for (let i = 0; i <= days; i++) {
        out.push({ externalId: `${eid}${i ? `#${i}` : ""}`.slice(0, 300), title, notes, kind, date: addDays(e.start.date, i) });
      }
    } else if (e.start.dateTime) {
      const at = new Date(e.start.dateTime);
      if (Number.isNaN(at.getTime())) continue;
      out.push({ externalId: eid.slice(0, 300), title, notes, kind, date: dateKeyInTimeZone(at, timeZone), time: timeInTimeZone(at, timeZone) });
    }
  }
  return out;
}

const authFetch = (url: string, token: string) =>
  fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT), cache: "no-store" });

export interface GoogleCalendarInfo {
  id: string;
  name: string;
  primary: boolean;
  /** Spuntato nell'elenco di Google Calendar: è il default quando lo studente non ha scelto. */
  selected: boolean;
}

/** Tutti i calendari che lo studente può leggere (verifiche, compiti, condivisi...), non solo il principale. */
export async function listGoogleCalendars(token: string): Promise<GoogleCalendarInfo[]> {
  const res = await authFetch(`${BASE}/users/me/calendarList?minAccessRole=reader&maxResults=50`, token);
  // Mai un elenco parziale: la sincronizzazione cancella gli eventi dei calendari che non vede.
  if (!res.ok) throw new Error(res.status === 403 ? "Permesso Calendar non concesso." : "Google Calendar non risponde.");
  const json = (await res.json()) as {
    items?: { id: string; summary?: string; summaryOverride?: string; primary?: boolean; selected?: boolean; hidden?: boolean; deleted?: boolean }[];
  };
  // shortcut: al massimo 50 calendari (una pagina di Google); alzare con la paginazione se servono di più.
  return (json.items ?? [])
    .filter((c) => !c.deleted && !c.hidden)
    .map((c) => ({ id: c.id, name: clean(c.summaryOverride || c.summary, 80) || "Calendario", primary: !!c.primary, selected: !!(c.selected || c.primary) }));
}

/** Quali calendari importare: la scelta dello studente, o (se non ha scelto) il principale e quelli spuntati. */
export function pickCalendars(all: GoogleCalendarInfo[], ids: string[] | null | undefined): GoogleCalendarInfo[] {
  const chosen = ids ? all.filter((c) => ids.includes(c.id)) : all.filter((c) => c.selected);
  return chosen.slice(0, MAX_CALENDARS);
}

async function listOne(token: string, calId: string, opts: { from: DateKey; to: DateKey }): Promise<GEvent[]> {
  const items: GEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 4; page++) {
    const q = new URLSearchParams({
      timeMin: new Date(`${opts.from}T00:00:00Z`).toISOString(),
      timeMax: new Date(`${addDays(opts.to, 1)}T00:00:00Z`).toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
      ...(pageToken ? { pageToken } : {}),
    });
    const res = await authFetch(`${BASE}/calendars/${encodeURIComponent(calId)}/events?${q}`, token);
    if (!res.ok) throw new Error(res.status === 403 ? "Permesso Calendar non concesso." : "Google Calendar non risponde.");
    const json = (await res.json()) as { items?: GEvent[]; nextPageToken?: string };
    items.push(...(json.items ?? []));
    pageToken = json.nextPageToken;
    if (!pageToken) break;
  }
  return items;
}

const tag = (id: string) => {
  let h = 0;
  for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  return `${h.toString(36)}~`;
};

export async function listCalendarEvents(token: string, opts: { from: DateKey; to: DateKey; timeZone: string; calendarIds?: string[] | null }): Promise<ImportedEvent[]> {
  const out: ImportedEvent[] = [];
  for (const c of pickCalendars(await listGoogleCalendars(token), opts.calendarIds)) {
    // Il principale tiene gli id di prima (nessun duplicato); gli altri hanno un prefisso per calendario.
    const items = await listOne(token, c.id, opts);
    out.push(...mapGoogleEvents(items, opts.timeZone, c.primary ? "" : tag(c.id)));
  }
  return out;
}
