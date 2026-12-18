import { isIP } from "node:net";
import { domainToASCII } from "node:url";

const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const tld = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
const nonPublicSuffixes = new Set(["localhost","local","localdomain","internal","intranet","private","corp","home","lan","test","invalid","example","onion","arpa","alt"]);
const reservedDocumentationDomains = ["example.com","example.net","example.org"];
export const websiteDomainChallengePrefix = "_smart-church-verification.";
export const maxWebsiteCustomHostnameLength = 253 - websiteDomainChallengePrefix.length - "www.".length;

/** Normalize one public DNS hostname without changing its www prefix. */
export function normalizeWebsiteDomainHost(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 1024) return null;
  const input = value.trim();
  if (!input || /[\s\p{Cc}\p{Cs}\/?#:@%\\[\]]/u.test(input)) return null;
  const ascii = domainToASCII(input.normalize("NFC")).toLowerCase().replace(/\.$/,"");
  if (!ascii || ascii.length > 253 || isIP(ascii)) return null;
  const labels = ascii.split(".");
  if (labels.length < 2 || !labels.every(part => label.test(part)) || !tld.test(labels.at(-1)!)
    || nonPublicSuffixes.has(labels.at(-1)!)
    || reservedDocumentationDomains.some(domain => ascii === domain || ascii.endsWith("." + domain))) return null;
  return ascii;
}

/** Every managed site reserves its base name and the corresponding canonical www name. */
export function normalizeWebsiteCustomHostname(value: unknown): string | null {
  const host = normalizeWebsiteDomainHost(value);
  if (!host) return null;
  const base = host.startsWith("www.") ? host.slice(4) : host;
  return base.length <= maxWebsiteCustomHostnameLength && !base.startsWith("www.") && normalizeWebsiteDomainHost(base) === base ? base : null;
}

export function websiteCustomHostnameIsReserved(base: string): boolean {
  let originHost: string | undefined;
  try {
    originHost = new URL(process.env.SMART_CHURCH_WEB_ORIGIN ?? "").hostname;
  } catch { /* Missing deployment origin is allowed by the local fixture. */ }
  const hosts = [originHost, process.env.SMART_CHURCH_DOMAIN, process.env.SMART_CHURCH_WEBSITE_DOMAIN_CNAME_TARGET,
    ...(process.env.SMART_CHURCH_DIRECT_HTTP_HOSTS ?? "").split(/[,\s]+/)];
  return hosts.some(host => {
    const reserved = normalizeWebsiteDomainHost(host);
    return reserved === base || reserved === "www." + base;
  });
}

function publicIPv4(address: string): boolean {
  if (isIP(address) !== 4) return false;
  const [a,b,c] = address.split(".").map(Number);
  return a !== 0 && a !== 10 && a !== 127 && a! < 224
    && !(a === 100 && b! >= 64 && b! <= 127)
    && !(a === 169 && b === 254)
    && !(a === 172 && b! >= 16 && b! <= 31)
    && !(a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99)))
    && !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    && !(a === 203 && b === 0 && c === 113);
}
function publicIPv6(address: string): string | null {
  if (isIP(address) !== 6 || address.includes("%")) return null;
  const canonical = new URL("http://[" + address + "]").hostname.slice(1,-1);
  const [first,second] = canonical.split(":").map(part => parseInt(part,16));
  // Global unicast allocation, excluding documentation and special-purpose ranges.
  if (!Number.isFinite(first) || first! < 0x2000 || first! > 0x3fff || first === 0x2002 || first === 0x3fff
    || (first === 0x2001 && (second === 0xdb8 || !Number.isFinite(second) || second! < 0x200))) return null;
  return canonical;
}

/** DNS routing hints are installed by deployment operators, independently of ownership proof. */
export function websiteCustomDomainTargetInstructions() {
  const addresses = (process.env.SMART_CHURCH_WEBSITE_DOMAIN_A_RECORDS ?? "").split(/[,\s]+/).filter(Boolean);
  const ipv4 = [...new Set(addresses.filter(publicIPv4))].sort();
  const ipv6 = [...new Set(addresses.map(publicIPv6).filter((address): address is string => address !== null))].sort();
  return { cname: normalizeWebsiteDomainHost(process.env.SMART_CHURCH_WEBSITE_DOMAIN_CNAME_TARGET), ipv4, ipv6 };
}
