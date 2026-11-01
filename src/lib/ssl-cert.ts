/**
 * SSL sertifika durumunu Node.js `tls` modülü ile canlı olarak alır.
 * Herhangi bir bağımlılık gerekmez.
 */
import * as tls from "tls";

export interface SslCertInfo {
  ok: boolean;
  domain: string;
  issuer: string | null;
  subject: string | null;
  validFrom: string | null;   // ISO
  validTo: string | null;     // ISO
  daysRemaining: number | null;
  fingerprint: string | null;
  altNames: string[];
  error?: string;
}

export async function getSslCertInfo(domain: string, timeoutMs = 6000): Promise<SslCertInfo> {
  return new Promise((resolve) => {
    const host = domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const empty: SslCertInfo = {
      ok: false, domain: host, issuer: null, subject: null,
      validFrom: null, validTo: null, daysRemaining: null,
      fingerprint: null, altNames: [],
    };

    const socket = tls.connect({
      host, port: 443, servername: host,
      rejectUnauthorized: false, timeout: timeoutMs,
    }, () => {
      try {
        const cert = socket.getPeerCertificate(true);
        socket.end();
        if (!cert || Object.keys(cert).length === 0) {
          return resolve({ ...empty, error: "Sertifika bulunamadı" });
        }
        const validFrom = cert.valid_from ? new Date(cert.valid_from) : null;
        const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
        const daysRemaining = validTo
          ? Math.floor((validTo.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
          : null;
        const altNames = (cert.subjectaltname ?? "")
          .split(",")
          .map((s) => s.trim().replace(/^DNS:/, ""))
          .filter(Boolean);

        resolve({
          ok: true,
          domain: host,
          issuer: (Array.isArray(cert.issuer?.O) ? cert.issuer.O[0] : cert.issuer?.O)
                ?? (Array.isArray(cert.issuer?.CN) ? cert.issuer.CN[0] : cert.issuer?.CN)
                ?? null,
          subject: (Array.isArray(cert.subject?.CN) ? cert.subject.CN[0] : cert.subject?.CN) ?? null,
          validFrom: validFrom?.toISOString() ?? null,
          validTo: validTo?.toISOString() ?? null,
          daysRemaining,
          fingerprint: cert.fingerprint256 ?? cert.fingerprint ?? null,
          altNames,
        });
      } catch (err) {
        resolve({ ...empty, error: err instanceof Error ? err.message : String(err) });
      }
    });

    socket.on("error", (err) => resolve({ ...empty, error: err.message }));
    socket.on("timeout", () => {
      socket.destroy();
      resolve({ ...empty, error: "Zaman aşımı" });
    });
  });
}
