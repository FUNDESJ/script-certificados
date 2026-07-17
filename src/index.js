import fs from "node:fs";
import path from "node:path";
import { config, validateConfig } from "./config.js";
import { loadCertificates } from "./sheets.js";
import { addCertificate, createSiteSession } from "./site.js";
import {
  certificateKey,
  readJson,
  safeFilename,
  timestamp,
  writeJson
} from "./utils.js";

function parseArguments() {
  const args = new Set(process.argv.slice(2));
  return {
    validateOnly: args.has("--validar"),
    reprocess: args.has("--reprocessar")
  };
}

async function main() {
  validateConfig();
  fs.mkdirSync(config.logsDir, { recursive: true });

  const args = parseArguments();
  const reprocess = config.reprocess || args.reprocess;
  const { certificates: loadedCertificates, csvUrl } = await loadCertificates(
    config.googleSheetUrl,
    config.sheetGid
  );

  // A validação sempre lê a planilha inteira. LIMIT vale somente para o cadastro.
  const certificates = args.validateOnly
    ? loadedCertificates
    : config.limit > 0
      ? loadedCertificates.slice(0, config.limit)
      : loadedCertificates;

  console.log("\nAUTOMAÇÃO DE CERTIFICADOS — FUNDESJ");
  console.log(`Planilha lida: ${certificates.length} certificado(s).`);
  console.log(`Aba CSV: ${csvUrl}`);
  console.log(`Modo de teste: ${config.dryRun ? "SIM" : "NÃO"}`);
  console.log(`Modo rápido: ${config.fastMode ? "SIM" : "NÃO"}`);

  if (args.validateOnly) {
    console.log("\nValidação concluída. Nenhum acesso ao site foi realizado.");
    console.table(certificates.slice(0, 10));
    return;
  }

  const history = readJson(config.historyFile, { processed: {} });
  history.processed ||= {};

  const pending = certificates.filter((certificate) => {
    const key = certificateKey(certificate);
    return reprocess || !history.processed[key];
  });

  console.log(`Pendentes nesta execução: ${pending.length}.`);

  if (pending.length === 0) {
    console.log("Nenhum certificado pendente. Use npm run reprocessar para repetir.");
    return;
  }

  const runId = timestamp();
  const resultFile = path.join(config.logsDir, `resultado-${runId}.json`);
  const results = [];
  let session;

  try {
    session = await createSiteSession(config);

    for (let index = 0; index < pending.length; index += 1) {
      const certificate = pending[index];
      const key = certificateKey(certificate);
      const label = certificate.codigo || `${certificate.nome} — ${certificate.curso}`;

      console.log(`\n[${index + 1}/${pending.length}] ${label}`);

      try {
        const outcome = await addCertificate(session.page, certificate, config);
        const status = outcome.dryRun
          ? "teste"
          : outcome.alreadyExists
            ? "já_existia"
            : "sucesso";

        results.push({ ...certificate, status, key, data: new Date().toISOString() });

        console.log(
          outcome.dryRun
            ? "✓ Preenchimento testado sem confirmar."
            : outcome.alreadyExists
              ? "✓ Certificado já existia no painel e foi marcado como processado."
              : "✓ Cadastrado com sucesso."
        );

        if (!outcome.dryRun) {
          history.processed[key] = {
            codigo: certificate.codigo,
            nome: certificate.nome,
            curso: certificate.curso,
            processedAt: new Date().toISOString(),
            source: outcome.alreadyExists ? "já_existia" : "cadastrado"
          };
          writeJson(config.historyFile, history);
        }

        if (config.dryRun) {
          console.log("Modo de teste: somente o primeiro registro foi validado.");
          break;
        }
      } catch (error) {
        let screenshot = null;

        if (config.saveErrorScreenshots) {
          screenshot = path.join(
            config.logsDir,
            `erro-${safeFilename(certificate.codigo || certificate.nome)}-${runId}.png`
          );
          await session.page
            .screenshot({ path: screenshot, fullPage: false })
            .catch(() => null);
        }

        const result = {
          ...certificate,
          status: "erro",
          key,
          erro: error.message,
          ...(screenshot ? { captura: screenshot } : {}),
          data: new Date().toISOString()
        };

        results.push(result);
        console.error(`✗ ${error.message}`);
        if (screenshot) console.error(`  Captura: ${screenshot}`);

        if (config.stopOnError) break;
      } finally {
        // Mantém um relatório textual leve sem gerar imagens de sucessos.
        writeJson(resultFile, results);
      }
    }
  } finally {
    writeJson(resultFile, results);
    await session?.context.close().catch(() => null);
  }

  const successes = results.filter((item) => item.status === "sucesso").length;
  const existing = results.filter((item) => item.status === "já_existia").length;
  const errors = results.filter((item) => item.status === "erro").length;
  const tests = results.filter((item) => item.status === "teste").length;

  console.log("\nRESUMO");
  console.log(`Sucessos: ${successes}`);
  console.log(`Já existentes: ${existing}`);
  console.log(`Erros: ${errors}`);
  console.log(`Testes: ${tests}`);
  console.log(`Relatório: ${resultFile}`);
}

main().catch((error) => {
  console.error("\nERRO FATAL");
  console.error(error.message);
  process.exitCode = 1;
});
