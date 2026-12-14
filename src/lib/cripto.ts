import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

/**
 * Cifra segredos guardados no banco (ex.: token da instância da uazapi) com
 * AES-256-GCM. Só roda no servidor.
 *
 * Chave: CREDENCIAIS_CHAVE (recomendado — qualquer texto longo e aleatório).
 * Sem ela, a chave é derivada (HKDF) da SUPABASE_SERVICE_ROLE_KEY, que já
 * existe no servidor — assim o recurso funciona sem configurar nada novo.
 * Se a chave mudar, o segredo antigo deixa de abrir e o CRM volta a usar as
 * variáveis de ambiente até a dona salvar o token de novo.
 *
 * Formato gravado: "v1.<iv>.<tag>.<cifrado>" (base64url).
 */

const VERSAO = "v1";

function chave(): Buffer {
  const propria = process.env.CREDENCIAIS_CHAVE?.trim();
  if (propria) return createHash("sha256").update(propria).digest();
  const base = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!base) throw new Error("Sem chave para cifrar credenciais (defina CREDENCIAIS_CHAVE).");
  return Buffer.from(hkdfSync("sha256", base, "crm-farmacia", "credenciais-integracao-v1", 32));
}

export function cifrar(texto: string): string {
  const iv = randomBytes(12);
  const cifra = createCipheriv("aes-256-gcm", chave(), iv);
  const dados = Buffer.concat([cifra.update(texto, "utf8"), cifra.final()]);
  return [VERSAO, iv.toString("base64url"), cifra.getAuthTag().toString("base64url"), dados.toString("base64url")].join(".");
}

/** Devolve null se o texto foi adulterado ou a chave mudou (nunca lança). */
export function decifrar(gravado: string): string | null {
  try {
    const [versao, iv, tag, dados] = gravado.split(".");
    if (versao !== VERSAO || !iv || !tag || !dados) return null;
    const decifra = createDecipheriv("aes-256-gcm", chave(), Buffer.from(iv, "base64url"));
    decifra.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decifra.update(Buffer.from(dados, "base64url")), decifra.final()]).toString("utf8");
  } catch {
    return null;
  }
}
