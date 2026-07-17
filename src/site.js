import path from "node:path";
import { chromium } from "playwright";
import { safeFilename, sleep } from "./utils.js";

async function firstVisible(locators) {
  for (const locator of locators) {
    const count = await locator.count().catch(() => 0);

    for (let index = 0; index < count; index += 1) {
      const candidate = locator.nth(index);

      if (await candidate.isVisible().catch(() => false)) {
        return candidate;
      }
    }
  }

  return null;
}

async function findLoginFields(page) {
  const user = await firstVisible([
    page.getByPlaceholder(/usu[aá]rio|login|user/i),

    page.locator(
      'input[name*="user" i], ' +
        'input[name*="login" i], ' +
        'input[name*="usuario" i]'
    ),

    page.locator('input[type="text"]')
  ]);

  const password = await firstVisible([
    page.getByPlaceholder(/senha|password/i),
    page.locator('input[type="password"]')
  ]);

  return {
    user,
    password
  };
}

async function findAddButton(page) {
  return firstVisible([
    page.getByRole("button", {
      name: /adicionar certificado/i
    }),

    page.getByRole("link", {
      name: /adicionar certificado/i
    }),

    page.locator("button").filter({
      hasText: /adicionar certificado/i
    }),

    page.locator("a").filter({
      hasText: /adicionar certificado/i
    })
  ]);
}

async function waitForAdminPanel(page, timeoutMs) {
  const button = page
    .getByRole("button", {
      name: /adicionar certificado/i
    })
    .first();

  const link = page
    .getByRole("link", {
      name: /adicionar certificado/i
    })
    .first();

  try {
    await Promise.any([
      button.waitFor({
        state: "visible",
        timeout: timeoutMs
      }),

      link.waitFor({
        state: "visible",
        timeout: timeoutMs
      })
    ]);
  } catch {
    return null;
  }

  return findAddButton(page);
}

async function loginIfNeeded(page, config) {
  await page.goto(config.adminUrl, {
    waitUntil: "domcontentloaded"
  });

  const existingAddButton = await findAddButton(page);

  if (existingAddButton) {
    console.log("✓ Sessão administrativa já autenticada.");
    return;
  }

  const { user, password } = await findLoginFields(page);

  if (!user || !password) {
    throw new Error(
      "O formulário de login não foi localizado."
    );
  }

  console.log("Preenchendo usuário...");

  await user.waitFor({
    state: "visible",
    timeout: config.timeoutMs
  });

  await user.scrollIntoViewIfNeeded();
  await user.click();
  await user.fill("");

  await user.pressSequentially(config.adminUser, {
    delay: 20
  });

  console.log("Preenchendo senha...");

  await password.waitFor({
    state: "visible",
    timeout: config.timeoutMs
  });

  await password.scrollIntoViewIfNeeded();
  await password.click();
  await password.fill("");

  await password.pressSequentially(config.adminPassword, {
    delay: 20
  });

  const typedUser = await user
    .inputValue()
    .catch(() => "");

  const typedPassword = await password
    .inputValue()
    .catch(() => "");

  if (typedUser !== config.adminUser) {
    throw new Error(
      `O usuário não foi preenchido corretamente. ` +
        `Obtido: "${typedUser}".`
    );
  }

  if (typedPassword !== config.adminPassword) {
    throw new Error(
      "A senha não foi preenchida corretamente."
    );
  }

  const loginButton = await firstVisible([
    page.getByRole("button", {
      name: /^logar$/i
    }),

    page.locator('button[type="submit"]').filter({
      hasText: /^\s*logar\s*$/i
    }),

    page.locator(
      'input[type="submit"][value="Logar" i]'
    ),

    page.locator("button").filter({
      hasText: /^\s*logar\s*$/i
    })
  ]);

  if (!loginButton) {
    throw new Error(
      'O botão "Logar" não foi encontrado.'
    );
  }

  await loginButton.waitFor({
    state: "visible",
    timeout: config.timeoutMs
  });

  await loginButton.scrollIntoViewIfNeeded();

  console.log('Clicando no botão "Logar"...');

  await loginButton.click({
    timeout: config.timeoutMs
  });

  let authenticatedButton = await waitForAdminPanel(
    page,
    config.timeoutMs
  );

  /*
   * Recuperação para sistemas que autenticam, mas não fazem
   * o redirecionamento automaticamente.
   */
  if (!authenticatedButton) {
    await page.goto(config.adminUrl, {
      waitUntil: "domcontentloaded"
    });

    authenticatedButton = await waitForAdminPanel(
      page,
      Math.min(config.timeoutMs, 7000)
    );
  }

  if (!authenticatedButton) {
    const messages = await page
      .locator(
        ".alert-danger:visible, " +
          ".invalid-feedback:visible, " +
          '[role="alert"]:visible'
      )
      .allInnerTexts()
      .catch(() => []);

    const message = messages
      .map((text) =>
        text.replace(/\s+/g, " ").trim()
      )
      .filter(Boolean)
      .join(" ");

    throw new Error(
      `O botão "Logar" foi clicado, mas o login não foi confirmado.${
        message
          ? ` Mensagem exibida: ${message}`
          : ""
      }`
    );
  }

  console.log("✓ Login realizado com sucesso.");
}

async function locateModal(page, timeoutMs) {
  /*
   * Aguarda especificamente o botão Confirmar aparecer.
   * Ele somente deve estar visível quando o modal estiver aberto.
   */
  const confirmButton = page
    .getByRole("button", {
      name: /^confirmar$/i
    })
    .last();

  await confirmButton.waitFor({
    state: "visible",
    timeout: timeoutMs
  });

  /*
   * Primeira tentativa:
   * encontra o ancestral do botão que contém os textos dos campos.
   */
  const containerByLabels = confirmButton
    .locator(
      "xpath=ancestor::*[" +
        ".//*[normalize-space()='Nome'] and " +
        ".//*[normalize-space()='Curso'] and " +
        ".//*[normalize-space()='Horas'] and " +
        ".//*[normalize-space()='Link']" +
        "][1]"
    )
    .first();

  const fieldsInLabelContainer = await containerByLabels
    .locator(
      'input:not([type="hidden"]), textarea'
    )
    .count()
    .catch(() => 0);

  if (fieldsInLabelContainer >= 5) {
    return containerByLabels;
  }

  /*
   * Segunda tentativa:
   * encontra o ancestral mais próximo que possua cinco campos.
   */
  const containerByInputs = confirmButton
    .locator(
      "xpath=ancestor::*[" +
        "count(.//input[not(@type='hidden')]) + " +
        "count(.//textarea) >= 5" +
        "][1]"
    )
    .first();

  const fieldsInInputContainer = await containerByInputs
    .locator(
      'input:not([type="hidden"]), textarea'
    )
    .count()
    .catch(() => 0);

  if (fieldsInInputContainer >= 5) {
    return containerByInputs;
  }

  /*
   * Última tentativa para modais convencionais.
   */
  const standardModal = await firstVisible([
    page.getByRole("dialog"),

    page.locator(
      ".modal.show:visible, " +
        ".modal-content:visible, " +
        ".swal2-popup:visible"
    )
  ]);

  if (standardModal) {
    return standardModal;
  }

  throw new Error(
    "O modal de adição de certificado não foi localizado."
  );
}

async function waitForFiveFields(modal, timeoutMs) {
  const fields = modal.locator(
    'input:not([type="hidden"]), textarea'
  );

  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const count = await fields
      .count()
      .catch(() => 0);

    const visibleFields = [];

    for (let index = 0; index < count; index += 1) {
      const field = fields.nth(index);

      if (await field.isVisible().catch(() => false)) {
        visibleFields.push(field);
      }
    }

    if (visibleFields.length >= 5) {
      return visibleFields;
    }

    await sleep(100);
  }

  throw new Error(
    "Os cinco campos do certificado não ficaram disponíveis."
  );
}

async function getCertificateFields(modal, timeoutMs) {
  const visibleFields = await waitForFiveFields(
    modal,
    timeoutMs
  );

  /*
   * Ordem apresentada pelo modal:
   *
   * 0 - Nome
   * 1 - Curso
   * 2 - Horas
   * 3 - Código
   * 4 - Link
   */
  return {
    nome: visibleFields[0],
    curso: visibleFields[1],
    horas: visibleFields[2],
    codigo: visibleFields[3],
    link: visibleFields[4]
  };
}

async function setNativeValue(field, value) {
  await field.evaluate(
    (element, nextValue) => {
      const prototype =
        element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;

      const descriptor =
        Object.getOwnPropertyDescriptor(
          prototype,
          "value"
        );

      if (descriptor?.set) {
        descriptor.set.call(
          element,
          String(nextValue ?? "")
        );
      } else {
        element.value = String(nextValue ?? "");
      }

      element.dispatchEvent(
        new Event("input", {
          bubbles: true
        })
      );

      element.dispatchEvent(
        new Event("change", {
          bubbles: true
        })
      );
    },
    String(value ?? "")
  );
}

async function fillAndVerify(
  field,
  value,
  fieldName
) {
  const expectedValue = String(value ?? "");

  await field.waitFor({
    state: "visible"
  });

  await field.scrollIntoViewIfNeeded();

  /*
   * Primeiro tenta o preenchimento padrão do Playwright.
   */
  await field.click();
  await field.fill(expectedValue);

  await sleep(50);

  let currentValue = await field
    .inputValue()
    .catch(() => "");

  /*
   * Caso o site possua um componente controlado que rejeite fill(),
   * usa o setter nativo e dispara os eventos input/change.
   */
  if (currentValue !== expectedValue) {
    await setNativeValue(field, expectedValue);
    await sleep(100);

    currentValue = await field
      .inputValue()
      .catch(() => "");
  }

  /*
   * Última tentativa: digitação real.
   */
  if (currentValue !== expectedValue) {
    await field.click();
    await field.press("ControlOrMeta+A");
    await field.press("Backspace");

    await field.pressSequentially(expectedValue, {
      delay: 5
    });

    await sleep(50);

    currentValue = await field
      .inputValue()
      .catch(() => "");
  }

  if (currentValue !== expectedValue) {
    throw new Error(
      `O campo "${fieldName}" não foi preenchido. ` +
        `Esperado: "${expectedValue}". ` +
        `Obtido: "${currentValue}".`
    );
  }

  console.log(`  ✓ ${fieldName} preenchido.`);
}

async function verifyAllFields(
  fields,
  certificate
) {
  const expected = {
    nome: String(certificate.nome ?? ""),
    curso: String(certificate.curso ?? ""),
    horas: String(certificate.horas ?? ""),
    codigo: String(certificate.codigo ?? ""),
    link: String(certificate.link ?? "")
  };

  const received = {
    nome: await fields.nome
      .inputValue()
      .catch(() => ""),

    curso: await fields.curso
      .inputValue()
      .catch(() => ""),

    horas: await fields.horas
      .inputValue()
      .catch(() => ""),

    codigo: await fields.codigo
      .inputValue()
      .catch(() => ""),

    link: await fields.link
      .inputValue()
      .catch(() => "")
  };

  const errors = [];

  for (const key of Object.keys(expected)) {
    if (expected[key] !== received[key]) {
      errors.push(
        `${key}: esperado "${expected[key]}", ` +
          `obtido "${received[key]}"`
      );
    }
  }

  if (errors.length > 0) {
    throw new Error(
      "Os campos foram alterados antes da confirmação: " +
        errors.join(" | ")
    );
  }
}

async function collectValidationMessage(
  page,
  modal
) {
  const messages = await page
    .locator(
      ".alert-danger:visible, " +
        ".invalid-feedback:visible, " +
        ".swal2-validation-message:visible, " +
        '[role="alert"]:visible'
    )
    .allInnerTexts()
    .catch(() => []);

  if (messages.length > 0) {
    return messages
      .map((text) =>
        text.replace(/\s+/g, " ").trim()
      )
      .filter(Boolean)
      .join(" ");
  }

  const modalText = await modal
    .innerText()
    .catch(() => "");

  return modalText
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

async function cancelModal(page, modal) {
  const cancelButton = await firstVisible([
    modal.getByRole("button", {
      name: /^cancelar$/i
    }),

    modal.getByRole("button", {
      name: /fechar/i
    }),

    modal.locator("button").filter({
      hasText: /^\s*cancelar\s*$/i
    })
  ]);

  if (cancelButton) {
    await cancelButton.click().catch(() => null);
  } else {
    await page.keyboard
      .press("Escape")
      .catch(() => null);
  }
}

async function ensureAdminPage(page, config) {
  let addButton = await findAddButton(page);

  if (addButton) {
    return addButton;
  }

  await page.goto(config.adminUrl, {
    waitUntil: "domcontentloaded"
  });

  addButton = await waitForAdminPanel(
    page,
    config.timeoutMs
  );

  if (!addButton) {
    throw new Error(
      "O botão 'Adicionar Certificado' não foi encontrado."
    );
  }

  return addButton;
}

async function certificateAlreadyVisible(
  page,
  code
) {
  if (!code) {
    return false;
  }

  return page
    .getByText(code, {
      exact: true
    })
    .first()
    .isVisible()
    .catch(() => false);
}

async function waitForSubmission(
  page,
  modal,
  certificate,
  config
) {
  const successSignals = [
    modal.waitFor({
      state: "hidden",
      timeout: config.submitTimeoutMs
    })
  ];

  if (certificate.codigo) {
    const codeInList = page
      .getByText(certificate.codigo, {
        exact: true
      })
      .first();

    successSignals.push(
      codeInList.waitFor({
        state: "visible",
        timeout: config.submitTimeoutMs
      })
    );
  }

  try {
    await Promise.any(successSignals);
  } catch {
    const validationMessage =
      await collectValidationMessage(
        page,
        modal
      );

    throw new Error(
      `O cadastro não pôde ser confirmado.${
        validationMessage
          ? ` Mensagem exibida: ${validationMessage}`
          : ""
      }`
    );
  }
}

export async function createSiteSession(config) {
  const context =
    await chromium.launchPersistentContext(
      config.profileDir,
      {
        headless: config.headless,

        viewport: config.headless
          ? {
              width: 1440,
              height: 900
            }
          : null,

        args: config.headless
          ? []
          : ["--start-maximized"]
      }
    );

  if (config.fastMode) {
    await context.route(
      "**/*",
      async (route) => {
        const resourceType =
          route.request().resourceType();

        if (
          ["image", "media", "font"].includes(
            resourceType
          )
        ) {
          await route.abort();
        } else {
          await route.continue();
        }
      }
    );
  }

  const pages = context.pages();

  const page =
    pages[0] ||
    (await context.newPage());

  page.setDefaultTimeout(config.timeoutMs);

  await loginIfNeeded(page, config);

  return {
    context,
    page
  };
}

export async function addCertificate(
  page,
  certificate,
  config
) {
  const addButton = await ensureAdminPage(
    page,
    config
  );

  if (
    await certificateAlreadyVisible(
      page,
      certificate.codigo
    )
  ) {
    return {
      dryRun: false,
      alreadyExists: true
    };
  }

  await addButton.click();

  const modal = await locateModal(
    page,
    config.timeoutMs
  );

  const fields = await getCertificateFields(
    modal,
    config.timeoutMs
  );

  console.log("  Preenchendo certificado...");

  /*
   * Preenchimento obrigatoriamente sequencial.
   */
  await fillAndVerify(
    fields.nome,
    certificate.nome,
    "Nome"
  );

  await fillAndVerify(
    fields.curso,
    certificate.curso,
    "Curso"
  );

  await fillAndVerify(
    fields.horas,
    certificate.horas,
    "Horas"
  );

  await fillAndVerify(
    fields.codigo,
    certificate.codigo,
    "Código"
  );

  await fillAndVerify(
    fields.link,
    certificate.link,
    "Link"
  );

  /*
   * Verifica novamente todos os campos após o último preenchimento.
   */
  await verifyAllFields(
    fields,
    certificate
  );

  console.log(
    "  ✓ Todos os campos foram conferidos."
  );

  if (config.dryRun) {
    /*
     * Mantém o modal visível durante três segundos para
     * permitir a conferência visual.
     */
    console.log(
      "  Modo de teste: mantendo o modal aberto por 3 segundos..."
    );

    await sleep(3000);

    await page.screenshot({
      path: path.join(
        config.logsDir,
        `teste-${safeFilename(
          certificate.codigo ||
            certificate.nome
        )}.png`
      ),

      fullPage: false
    });

    await cancelModal(page, modal);

    return {
      dryRun: true,
      alreadyExists: false
    };
  }

  const confirmButton = await firstVisible([
    modal.getByRole("button", {
      name: /^confirmar$/i
    }),

    modal.locator("button").filter({
      hasText: /^\s*confirmar\s*$/i
    }),

    modal.locator('button[type="submit"]')
  ]);

  if (!confirmButton) {
    throw new Error(
      "O botão 'Confirmar' não foi encontrado."
    );
  }

  await confirmButton.click();

  await waitForSubmission(
    page,
    modal,
    certificate,
    config
  );

  if (config.delayMs > 0) {
    await sleep(config.delayMs);
  }

  return {
    dryRun: false,
    alreadyExists: false
  };
}