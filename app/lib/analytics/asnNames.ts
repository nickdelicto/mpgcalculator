/**
 * Human-readable names for the ASNs we actually see, and whether each one is
 * a datacenter.
 *
 * Cloudflare exposes the AS *number* but has no field for the AS *name*, so
 * the number is what gets stored and this file turns it into something a
 * person can read. It is deliberately a short list rather than a bundled
 * database: the point is not to name every network on the internet, it is to
 * answer one question on the dashboard, which is whether a visit came from a
 * person's internet provider or from a rented server.
 *
 * WHY THE DATACENTER FLAG IS THE USEFUL PART
 *
 * On the sister site (RN Jobs Remote), thirty days of traffic was roughly 95% automated, and
 * no country-based rule could see it: three of the four heaviest source IPs
 * belonged to one Indian VPS provider announcing prefixes that geolocate to
 * Canada. Network type is the axis that separates a person on Comcast from a
 * scraper on a Frankfurt cloud VM.
 *
 * Unknown numbers render as "AS12345" with type `unknown`, which is honest and
 * still groupable. Add entries as they show up rather than pre-filling guesses.
 */

// type: 'isp' = consumer or business access network, a real person plausibly
// browses from here. 'datacenter' = hosting, cloud or VPS, a visit from here
// is a server. 'mobile' = mobile carrier. 'edu' = education network.
export const ASN_INFO: Record<number, { name: string; type: string }> = {
  // Consumer ISPs seen in our own traffic
  7922: { name: 'Comcast', type: 'isp' },
  7018: { name: 'AT&T', type: 'isp' },
  11427: { name: 'Spectrum', type: 'isp' },
  11351: { name: 'Spectrum', type: 'isp' },
  20001: { name: 'Spectrum', type: 'isp' },
  701: { name: 'Verizon', type: 'isp' },
  22773: { name: 'Cox', type: 'isp' },
  20115: { name: 'Charter', type: 'isp' },
  209: { name: 'CenturyLink', type: 'isp' },
  10796: { name: 'Spectrum', type: 'isp' },
  13940: { name: 'Frontier', type: 'isp' },
  18838: { name: 'Astound', type: 'isp' },
  11686: { name: 'Sonic', type: 'isp' },
  394437: { name: 'Wideopenwest', type: 'isp' },
  6167: { name: 'Verizon Wireless', type: 'mobile' },
  21928: { name: 'T-Mobile US', type: 'mobile' },
  6407: { name: 'AT&T Mobility', type: 'mobile' },

  // Hosting, cloud and VPS. A visit from one of these is a server.
  207990: { name: 'HostRoyale', type: 'datacenter' },
  8560: { name: 'IONOS', type: 'datacenter' },
  16509: { name: 'Amazon AWS', type: 'datacenter' },
  14618: { name: 'Amazon AWS', type: 'datacenter' },
  15169: { name: 'Google', type: 'datacenter' },
  396982: { name: 'Google Cloud', type: 'datacenter' },
  8075: { name: 'Microsoft Azure', type: 'datacenter' },
  14061: { name: 'DigitalOcean', type: 'datacenter' },
  24940: { name: 'Hetzner', type: 'datacenter' },
  16276: { name: 'OVH', type: 'datacenter' },
  63949: { name: 'Akamai / Linode', type: 'datacenter' },
  20473: { name: 'Vultr', type: 'datacenter' },
  51167: { name: 'Contabo', type: 'datacenter' },
  9009: { name: 'M247', type: 'datacenter' },
  60068: { name: 'Datacamp', type: 'datacenter' },
  13335: { name: 'Cloudflare', type: 'datacenter' },
  54113: { name: 'Fastly', type: 'datacenter' },
  62240: { name: 'Clouvider', type: 'datacenter' },
  212238: { name: 'Datacamp', type: 'datacenter' },
  135377: { name: 'UCloud', type: 'datacenter' },
  45102: { name: 'Alibaba Cloud', type: 'datacenter' },
  132203: { name: 'Tencent Cloud', type: 'datacenter' },
};

/**
 * @param {number|string|bigint|null} asn
 * @returns {{asn: number|null, label: string, type: string}}
 */
export function describeAsn(asn: number | string | bigint | null | undefined): { asn: number | null; label: string; type: string } {
  if (asn === null || asn === undefined || asn === '') {
    return { asn: null, label: 'Unknown network', type: 'unknown' };
  }
  const n = Number(asn);
  if (!Number.isFinite(n) || n <= 0) {
    return { asn: null, label: 'Unknown network', type: 'unknown' };
  }
  const hit = ASN_INFO[n];
  return hit
    ? { asn: n, label: `${hit.name} (AS${n})`, type: hit.type }
    : { asn: n, label: `AS${n}`, type: 'unknown' };
}

/** True only where we positively know it is hosting. Unknown is not a claim. */
export function isDatacenterAsn(asn: number | string | null): boolean {
  return describeAsn(asn).type === 'datacenter';
}


