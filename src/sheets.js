import { parse } from "csv-parse/sync";
import { normalizeText } from "./utils.js";

const FIELD_ALIASES = {
  nome: ["nome", "participante", "aluno", "beneficiario", "beneficiário"],
  curso: ["curso", "evento", "atividade", "formacao", "formação", "capacitacao", "capacitação"],
  horas: ["horas", "carga horaria", "carga horária", "cargahoraria", "duracao", "duração"],
  codigo: ["codigo", "código", "cod", "code", "identificador"],
  link: ["link", "url", "endereco", "endereço", "certificado", "link do certificado"]
};

function extractSpreadsheetId(url) {
  const match = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match?.[1] || null;
}

function extractGid(url, fallbackGid) {
  try {
    const parsed = new URL(url);
    const queryGid = parsed.searchParams.get("gid");
    const hashGid = new URLSearchParams(parsed.hash.replace(/^#/, "")).get("gid");
    return queryGid || hashGid || String(fallbackGid || "").trim() || null;
  } catch {
    return String(fallbackGid || "").trim() || null;
  }
}

export function buildCsvUrl(sheetUrl, fallbackGid = "") {
  if (/([?&](output|format)=csv)|\/pub\?[^#]*output=csv/i.test(sheetUrl)) {
    return sheetUrl;
  }

  const spreadsheetId = extractSpreadsheetId(sheetUrl);
  if (!spreadsheetId) {
    throw new Error(
      "A URL da planilha não parece ser uma URL válida do Google Planilhas."
    );
  }

  const gid = extractGid(sheetUrl, fallbackGid);
  const baseUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv`;
  return gid ? `${baseUrl}&gid=${encodeURIComponent(gid)}` : baseUrl;
}

function findColumn(headers, aliases) {
  const normalizedHeaders = new Map(
    headers.map((header) => [normalizeText(header), header])
  );

  for (const alias of aliases) {
    const found = normalizedHeaders.get(normalizeText(alias));
    if (found) return found;
  }

  return null;
}

function mapRows(rows) {
  if (rows.length === 0) {
    throw new Error("A planilha não possui linhas de dados.");
  }

  const headers = Object.keys(rows[0]);
  const columns = {};

  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    columns[field] = findColumn(headers, aliases);
  }

  const missingColumns = Object.entries(columns)
    .filter(([, header]) => !header)
    .map(([field]) => field);

  if (missingColumns.length > 0) {
    throw new Error(
      `Colunas obrigatórias não encontradas: ${missingColumns.join(", ")}. ` +
      `Cabeçalhos encontrados: ${headers.join(" | ")}. ` +
      "Use: Nome | Curso | Horas | Código | Link."
    );
  }

  const certificates = rows
    .map((row, index) => ({
      linha: index + 2,
      nome: String(row[columns.nome] ?? "").trim(),
      curso: String(row[columns.curso] ?? "").trim(),
      horas: String(row[columns.horas] ?? "").trim(),
      codigo: String(row[columns.codigo] ?? "").trim(),
      link: String(row[columns.link] ?? "").trim()
    }))
    .filter((row) => row.nome || row.curso || row.horas || row.codigo || row.link);

  const requiredFields = ["nome", "curso", "horas", "codigo", "link"];
  const invalidRows = certificates
    .map((certificate) => ({
      linha: certificate.linha,
      faltando: requiredFields.filter((field) => !certificate[field])
    }))
    .filter((item) => item.faltando.length > 0);

  if (invalidRows.length > 0) {
    const details = invalidRows
      .slice(0, 10)
      .map((item) => `linha ${item.linha}: ${item.faltando.join(", ")}`)
      .join("; ");

    throw new Error(
      `Existem linhas incompletas na planilha (${details}). ` +
      "Preencha Nome, Curso, Horas, Código e Link antes de executar."
    );
  }

  return certificates;
}

export async function loadCertificates(sheetUrl, sheetGid) {
  const csvUrl = buildCsvUrl(sheetUrl, sheetGid);
  const response = await fetch(csvUrl, {
    redirect: "follow",
    headers: {
      "User-Agent": "Mozilla/5.0 CertificadosFundesj/1.1",
      Accept: "text/csv,text/plain,*/*"
    }
  });

  if (!response.ok) {
    throw new Error(
      `Não foi possível baixar a planilha: HTTP ${response.status}. ` +
      "Confirme o compartilhamento como 'Qualquer pessoa com o link — Leitor'."
    );
  }

  const contentType = response.headers.get("content-type") || "";
  const body = await response.text();

  if (
    contentType.includes("text/html") ||
    /<html|accounts\.google\.com|ServiceLogin/i.test(body.slice(0, 2000))
  ) {
    throw new Error(
      "O Google pediu autenticação para acessar a planilha. " +
      "Compartilhe-a como 'Qualquer pessoa com o link — Leitor' ou use um link CSV publicado."
    );
  }

  const rows = parse(body.replace(/^\uFEFF/, ""), {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true
  });

  const certificates = mapRows(rows);

  if (certificates.length === 0) {
    throw new Error("Nenhum certificado válido foi encontrado na planilha.");
  }

  return { certificates, csvUrl };
}
