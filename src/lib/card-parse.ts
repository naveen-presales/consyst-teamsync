/**
 * Turns the raw OCR text of a visiting card into vendor fields (company, person, role, phone, email, website, address).
 * Rule-based guesses only; the user always reviews the result before saving.
 */

export interface CardFields {
  company: string;
  person: string;
  role: string;
  phone: string;
  email: string;
  website: string;
  address: string;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const WEBSITE = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|ae|in|co|biz|io|info|sa|om|qa|bh|kw|uk|de)(?:\.[a-z]{2})?\b(?:\/\S*)?/i;
const PHONE = /\+?\d[\d\s().-]{6,}\d/g;
const ARABIC = /[؀-ۿ]/;
const COMPANY_WORDS =
  /\b(L\.?L\.?C|FZE|FZCO|FZ-?LLC|FZC|Pvt|Private|Ltd|Limited|Inc|Corp|Corporation|Company|Co\.|Trading|Engineering|Technologies|Technology|Solutions|Systems|Industries|Industrial|Automation|Electricals?|Electric|Electronics|Controls|Group|Enterprises?|International|Services|GmbH|PLC|W\.?L\.?L|Infotech|Contracting)\b/i;
const ROLE_WORDS =
  /\b(Manager|Engineer|Director|Sales|Executive|Head|Officer|Consultant|Specialist|Lead|President|CEO|CTO|COO|CFO|Founder|Partner|Coordinator|Representative|Supervisor|Account|Business Development|Technical|Proprietor|Owner|Analyst|Architect|Administrator|Assistant|Procurement|Purchase)\b/i;
const ADDRESS_WORDS =
  /\b(P\.?\s?O\.?\s?Box|Street|St\.|Road|Rd\.?|Floor|Flr|Building|Bldg|Tower|Office|Suite|Plot|Area|Zone|Dubai|Abu Dhabi|Sharjah|Ajman|UAE|U\.A\.E|India|Oman|Muscat|Qatar|Doha|Saudi|Riyadh|Jeddah|Dammam|KSA|Bahrain|Kuwait|Mumbai|Delhi|Bangalore|Bengaluru|Chennai|Pune|Hyderabad|Kochi|Cochin)\b/i;
const FREE_MAIL = /^(gmail|yahoo|hotmail|outlook|live|icloud|aol|rediffmail|protonmail)$/i;

/** Extracts the best guess for each field from the OCR text of one or both sides of a card. */
export function parseCardText(text: string): CardFields {
  // OCR often puts spaces around "@" and "."; close them up so the email pattern matches.
  const cleaned = text.replace(/\s*@\s*/g, "@").replace(/(\w)\s+\.(com|net|org|ae|in)\b/gi, "$1.$2");
  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").replace(/^[^A-Za-z0-9+(؀-ۿ]+|[|_~]+$/g, "").trim())
    .filter((l) => l.length > 1);

  const email = cleaned.match(EMAIL)?.[0] ?? "";

  // A website is a domain that is not part of the email address.
  let website = "";
  for (const l of lines) {
    if (EMAIL.test(l)) continue;
    const m = l.match(WEBSITE);
    if (m && /www\.|https?:|\.[a-z]{2,}/i.test(m[0])) {
      website = m[0];
      break;
    }
  }

  // Phone: prefer a mobile line, skip fax lines, then take the first number with at least 8 digits.
  const phoneLines = lines.filter((l) => !/\bfax\b|^f\s*[:.]/i.test(l));
  const mobileFirst = [...phoneLines.filter((l) => /\b(m|mob|mobile|cell|gsm)\b\s*[:.]?/i.test(l)), ...phoneLines];
  let phone = "";
  for (const l of mobileFirst) {
    const hit = (l.match(PHONE) ?? []).find((p) => p.replace(/\D/g, "").length >= 8);
    if (hit) {
      phone = hit.replace(/\s+/g, " ").trim();
      break;
    }
  }

  // Lines that are contact details or Arabic are never a name, company, role or address.
  const textLines = lines.filter(
    (l) => !ARABIC.test(l) && !EMAIL.test(l) && !(l.match(PHONE) ?? []).some((p) => p.replace(/\D/g, "").length >= 8),
  );
  const isWebsiteLine = (l: string) => !!website && l.includes(website);

  let company = textLines.find((l) => COMPANY_WORDS.test(l) && !isWebsiteLine(l) && !ADDRESS_WORDS.test(l)) ?? "";
  if (!company && email) {
    // Fall back to the email domain ("info@rittal.in" -> "Rittal"), unless it is a free mail provider.
    const label = email.split("@")[1]?.split(".")[0] ?? "";
    if (label && !FREE_MAIL.test(label)) company = label.charAt(0).toUpperCase() + label.slice(1);
  }

  const roleIdx = textLines.findIndex((l) => ROLE_WORDS.test(l) && l !== company && !ADDRESS_WORDS.test(l));
  const role = roleIdx >= 0 ? textLines[roleIdx] ?? "" : "";

  // A name is 2-4 words of letters only, and not the company, role, address or website.
  const looksLikeName = (l: string) =>
    l !== company &&
    l !== role &&
    !COMPANY_WORDS.test(l) &&
    !ROLE_WORDS.test(l) &&
    !ADDRESS_WORDS.test(l) &&
    !isWebsiteLine(l) &&
    /^[A-Za-z][A-Za-z.' -]*$/.test(l) &&
    l.split(" ").filter(Boolean).length >= 2 &&
    l.split(" ").filter(Boolean).length <= 4;
  const candidates = textLines.filter(looksLikeName);
  const local = email.split("@")[0]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
  // Prefer the name whose first word appears in the email, then the line just above the role, then the first candidate.
  const rolePreviousLine = roleIdx > 0 ? textLines[roleIdx - 1] : undefined;
  const person =
    candidates.find((l) => local && local.includes(l.split(" ")[0]?.toLowerCase() ?? "")) ??
    (rolePreviousLine && looksLikeName(rolePreviousLine) ? rolePreviousLine : undefined) ??
    candidates[0] ??
    "";

  const address = textLines
    .filter((l) => ADDRESS_WORDS.test(l) && l !== company && l !== role && !isWebsiteLine(l))
    .join(", ");

  return { company, person, role, phone, email, website, address };
}