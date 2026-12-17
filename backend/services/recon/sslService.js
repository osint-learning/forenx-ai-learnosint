const tls = require("tls");
const crypto = require("crypto");
const axios = require("axios");
const { validateTarget } = require("./targetValidator");
const { createFinding, createModuleResult } = require("./reconResultSchema");

async function fetchCertificateTransparency(domain) {
    try {
        const res = await axios.get(`https://crt.sh/?q=${encodeURIComponent(domain)}&output=json`, {
            timeout: 4000,
            validateStatus: () => true,
            headers: { "User-Agent": "ForenX-OSINT-Recon/2.0" },
        });
        if (res.status !== 200 || !Array.isArray(res.data)) {
            return { available: false, source: "crt.sh", retrievedAt: new Date().toISOString(), entries: [] };
        }
        const entries = res.data.slice(0, 10).map((e) => ({
            id: e.id,
            issuerName: e.issuer_name || "Unknown",
            commonName: e.common_name || "",
            nameValue: e.name_value || "",
            notBefore: e.not_before || null,
            notAfter: e.not_after || null,
        }));
        return {
            available: true,
            source: "crt.sh",
            retrievedAt: new Date().toISOString(),
            totalObserved: res.data.length,
            entries,
        };
    } catch {
        return { available: false, source: "crt.sh", retrievedAt: new Date().toISOString(), entries: [] };
    }
}

const getSSLInfo = async (rawDomain) => {
    const start = Date.now();
    let validated;
    try {
        validated = await validateTarget(rawDomain, { resolveDns: true });
    } catch (err) {
        return {
            ...createModuleResult({
                module: "SSL Certificate Analysis",
                success: false,
                target: String(rawDomain || ""),
                duration: Date.now() - start,
                errors: [err.message],
            }),
            valid: false,
            error: err.message,
        };
    }

    const domain = validated.domain;
    const connectHost =
        Array.isArray(validated.resolvedAddresses) && validated.resolvedAddresses.length > 0
            ? validated.resolvedAddresses[0]
            : domain;

    function extractX509CryptoDetails(rawCert) {
        if (!rawCert || typeof crypto.X509Certificate !== "function") {
            return { signatureAlgorithm: null, publicKeyAlgorithm: null, keySize: null };
        }
        try {
            const x509 = new crypto.X509Certificate(rawCert);
            const keyDetails = x509.publicKey?.asymmetricKeyDetails || {};
            return {
                signatureAlgorithm: x509.signatureAlgorithm || null,
                publicKeyAlgorithm: x509.publicKey?.asymmetricKeyType || null,
                keySize: keyDetails.modulusLength || (keyDetails.namedCurve ? keyDetails.namedCurve : null),
            };
        } catch {
            return { signatureAlgorithm: null, publicKeyAlgorithm: null, keySize: null };
        }
    }

    return new Promise((resolve) => {
        const socket = tls.connect(
            443,
            connectHost,
            {
                servername: domain,
                rejectUnauthorized: false, // Inspected explicitly below via socket.authorized & checkServerIdentity
            },
            async () => {
                try {
                    const cert = socket.getPeerCertificate(true);
                    if (!cert || Object.keys(cert).length === 0) {
                        socket.end();
                        return resolve({
                            ...createModuleResult({
                                module: "SSL Certificate Analysis",
                                success: false,
                                target: domain,
                                duration: Date.now() - start,
                                errors: ["No SSL certificate presented by server."],
                            }),
                            valid: false,
                            error: "No SSL certificate found.",
                        });
                    }

                    const validFrom = new Date(cert.valid_from);
                    const validTo = new Date(cert.valid_to);
                    const today = new Date();
                    const daysRemaining = Math.ceil((validTo - today) / (1000 * 60 * 60 * 24));
                    const expired = daysRemaining < 0;
                    const notYetValid = validFrom > today;

                    const sanRaw = cert.subjectaltname || "";
                    const subjectAltNames = sanRaw
                        ? sanRaw.split(",").map((s) => s.trim().replace(/^DNS:/i, ""))
                        : [];

                    const identityErr = tls.checkServerIdentity(domain, cert);
                    const hostnameMatch = !identityErr;
                    const chainAuthorized = Boolean(socket.authorized);
                    const authorizationError = socket.authorizationError || null;

                    const issuerName = cert.issuer?.O || cert.issuer?.CN || "Unknown";
                    const subjectName = cert.subject?.CN || cert.subject?.O || "Unknown";
                    const selfSigned =
                        Boolean(
                            authorizationError === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
                                authorizationError === "SELF_SIGNED_CERT_IN_CHAIN" ||
                                (cert.issuer &&
                                    cert.subject &&
                                    JSON.stringify(cert.issuer) === JSON.stringify(cert.subject))
                        );

                    // Collect chain summary with Leaf / Intermediate / Root roles and X.509 crypto details
                    const chain = [];
                    let cursor = cert;
                    const seenFingerprints = new Set();
                    while (cursor && cursor.fingerprint256 && !seenFingerprints.has(cursor.fingerprint256) && chain.length < 10) {
                        seenFingerprints.add(cursor.fingerprint256);
                        const isSelfIssued =
                            cursor.issuer && cursor.subject && JSON.stringify(cursor.issuer) === JSON.stringify(cursor.subject);
                        const role = chain.length === 0 ? "Leaf" : isSelfIssued ? "Root" : "Intermediate";
                        const chainCrypto = extractX509CryptoDetails(cursor.raw);
                        chain.push({
                            role,
                            subject: cursor.subject?.CN || cursor.subject?.O || "Unknown",
                            issuer: cursor.issuer?.O || cursor.issuer?.CN || "Unknown",
                            validTo: cursor.valid_to,
                            fingerprint256: cursor.fingerprint256 || null,
                            signatureAlgorithm: chainCrypto.signatureAlgorithm,
                            publicKeyAlgorithm: chainCrypto.publicKeyAlgorithm,
                            keySize: chainCrypto.keySize,
                        });
                        cursor = cursor.issuerCertificate && cursor.issuerCertificate !== cursor ? cursor.issuerCertificate : null;
                    }

                    // Extract signature algorithm & public key details via shared helper
                    const { signatureAlgorithm, publicKeyAlgorithm, keySize } = extractX509CryptoDetails(cert.raw);

                    const expiryWarningLevel = expired
                        ? "Expired"
                        : daysRemaining <= 7
                          ? "Critical"
                          : daysRemaining <= 30
                            ? "Warning"
                            : "Healthy";

                    const protocol = typeof socket.getProtocol === "function" ? socket.getProtocol() : null;
                    const cipherInfo = typeof socket.getCipher === "function" ? socket.getCipher() : null;
                    let ephemeralKeyInfo = null;
                    if (typeof socket.getEphemeralKeyInfo === "function") {
                        try {
                            const eph = socket.getEphemeralKeyInfo();
                            if (eph && (eph.type || eph.name || eph.size)) {
                                ephemeralKeyInfo = {
                                    type: eph.type || null,
                                    name: eph.name || null,
                                    size: Number.isFinite(Number(eph.size)) ? Number(eph.size) : null,
                                };
                            }
                        } catch {
                            // Ephemeral key info not available
                        }
                    }

                    const isSecure = chainAuthorized && hostnameMatch && !expired && !notYetValid && !selfSigned;

                    const findings = [];
                    if (expired) {
                        findings.push(
                            createFinding({
                                category: "SSL/TLS",
                                title: "Expired SSL Certificate",
                                description: `Certificate expired on ${validTo.toISOString()}.`,
                                severity: "High",
                                affectedAsset: domain,
                                evidence: `validTo=${validTo.toISOString()}`,
                                sourceModule: "SSL Certificate Analysis",
                                recommendation: "Renew and deploy a valid TLS certificate immediately.",
                            })
                        );
                    } else if (daysRemaining <= 30) {
                        findings.push(
                            createFinding({
                                category: "SSL/TLS",
                                title: "SSL Certificate Expiring Soon",
                                description: `Certificate expires in ${daysRemaining} days.`,
                                severity: "Medium",
                                affectedAsset: domain,
                                evidence: `daysRemaining=${daysRemaining}`,
                                sourceModule: "SSL Certificate Analysis",
                                recommendation: "Schedule certificate renewal before expiration.",
                            })
                        );
                    }

                    if (!hostnameMatch) {
                        findings.push(
                            createFinding({
                                category: "SSL/TLS",
                                title: "SSL Hostname Mismatch",
                                description: `Certificate does not match hostname ${domain}.`,
                                severity: "High",
                                affectedAsset: domain,
                                evidence: identityErr?.message || `SANs: ${subjectAltNames.join(", ")}`,
                                sourceModule: "SSL Certificate Analysis",
                                recommendation: "Ensure the target hostname is listed in the certificate SANs.",
                            })
                        );
                    }

                    if (selfSigned) {
                        findings.push(
                            createFinding({
                                category: "SSL/TLS",
                                title: "Self-Signed Certificate Detected",
                                description: "Certificate is self-signed and not trusted by public CAs.",
                                severity: "High",
                                affectedAsset: domain,
                                evidence: authorizationError || `Issuer=${issuerName}`,
                                sourceModule: "SSL Certificate Analysis",
                                recommendation: "Replace self-signed certificate with one issued by a trusted CA.",
                            })
                        );
                    } else if (!chainAuthorized) {
                        findings.push(
                            createFinding({
                                category: "SSL/TLS",
                                title: "Untrusted Certificate Chain",
                                description: `TLS chain validation failed: ${authorizationError || "unknown reason"}.`,
                                severity: "High",
                                affectedAsset: domain,
                                evidence: String(authorizationError),
                                sourceModule: "SSL Certificate Analysis",
                                recommendation: "Install missing intermediate CA certificates or use a trusted CA.",
                            })
                        );
                    }

                    if (protocol && (protocol === "TLSv1" || protocol === "TLSv1.1")) {
                        findings.push(
                            createFinding({
                                category: "SSL/TLS",
                                title: `Deprecated TLS Protocol (${protocol})`,
                                description: `Server negotiated deprecated protocol ${protocol}.`,
                                severity: "Medium",
                                affectedAsset: domain,
                                evidence: `protocol=${protocol}`,
                                sourceModule: "SSL Certificate Analysis",
                                recommendation: "Disable TLS 1.0/1.1 and enforce TLS 1.2 or TLS 1.3.",
                            })
                        );
                    }

                    socket.end();

                    const certificateTransparency = await fetchCertificateTransparency(domain);
                    const duration = Date.now() - start;
                    const sslPayload = {
                        issuer: issuerName,
                        subject: subjectName,
                        validFrom,
                        validTo,
                        daysRemaining,
                        expiryWarningLevel,
                        expired,
                        notYetValid,
                        hostnameMatch,
                        chainAuthorized,
                        authorizationError,
                        selfSigned,
                        valid: isSecure,
                        subjectAltNames,
                        fingerprint256: cert.fingerprint256 || null,
                        serialNumber: cert.serialNumber || null,
                        signatureAlgorithm,
                        publicKeyAlgorithm,
                        keySize,
                        protocol,
                        cipher: cipherInfo?.name || null,
                        ephemeralKeyInfo,
                        chain,
                        chainIncomplete: !chainAuthorized && chain.length <= 1,
                        certificateTransparency,
                    };

                    resolve({
                        ...createModuleResult({
                            module: "SSL Certificate Analysis",
                            success: true,
                            target: domain,
                            duration,
                            data: sslPayload,
                            findings,
                            errors: [],
                        }),
                        ...sslPayload,
                    });
                } catch (err) {
                    socket.destroy();
                    resolve({
                        ...createModuleResult({
                            module: "SSL Certificate Analysis",
                            success: false,
                            target: domain,
                            duration: Date.now() - start,
                            errors: [err.message],
                        }),
                        valid: false,
                        error: err.message,
                    });
                }
            }
        );

        socket.setTimeout(10000, () => {
            socket.destroy();
            resolve({
                ...createModuleResult({
                    module: "SSL Certificate Analysis",
                    success: false,
                    target: domain,
                    duration: Date.now() - start,
                    errors: ["SSL connection timed out."],
                }),
                valid: false,
                error: "SSL connection timed out.",
            });
        });

        socket.on("error", (err) => {
            resolve({
                ...createModuleResult({
                    module: "SSL Certificate Analysis",
                    success: false,
                    target: domain,
                    duration: Date.now() - start,
                    errors: [err.message],
                }),
                valid: false,
                error: err.message,
            });
        });
    });
};

module.exports = {
    getSSLInfo,
};
