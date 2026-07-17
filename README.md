# Automação de Certificados — Fundesj

## Estrutura da planilha

A primeira linha deve conter:

| Nome | Curso | Horas | Código | Link |
|---|---|---:|---|---|
| Maria da Silva | Curso de Exemplo | 20 | CERT-001 | https://exemplo.com/certificado |

A ordem pode variar. O script também reconhece variações como `Carga Horária`, `URL`, `Participante` e `Formação`.

## Instalação

É necessário ter o Node.js 20 ou superior.

No Windows, dê dois cliques em:

```text
instalar.bat
```

## Validar a planilha

Execute:

```text
validar-planilha.bat
```

A validação sempre lê a planilha inteira, mesmo quando `LIMIT=1` estiver configurado.

## Teste seguro

No `.env`:

```env
DRY_RUN=true
LIMIT=0
```

Execute `executar.bat`. O script preencherá apenas o primeiro registro e cancelará sem confirmar. Somente nesse teste é criada uma captura de conferência.

## Cadastro real

Primeiro teste apenas um:

```env
DRY_RUN=false
LIMIT=1
```

Depois, para todos:

```env
DRY_RUN=false
LIMIT=0
```

Execute `executar.bat`.

## Configurações de velocidade

```env
HEADLESS=true
FAST_MODE=true
SAVE_ERROR_SCREENSHOTS=false
DELAY_MS=0
TIMEOUT_MS=12000
SUBMIT_TIMEOUT_MS=8000
```

- `HEADLESS=true`: executa sem abrir a janela do navegador e tende a ser mais rápido.
- `FAST_MODE=true`: bloqueia imagens, vídeos e fontes.
- `SAVE_ERROR_SCREENSHOTS=false`: não gera imagens quando ocorre erro.
- `DELAY_MS=0`: não aplica pausa entre os cadastros.
- Os timeouts são apenas limites máximos; o script avança imediatamente quando detecta sucesso.

Para acompanhar visualmente, altere temporariamente:

```env
HEADLESS=false
```

Para investigar um erro com captura:

```env
SAVE_ERROR_SCREENSHOTS=true
```

## Histórico e relatórios

Sucessos e registros já existentes são salvos em:

```text
logs/processados.json
```

Cada execução gera um relatório leve em:

```text
logs/resultado-AAAA-MM-DD-HHMMSS.json
```

Nenhuma imagem é gerada para cadastros bem-sucedidos.

# script-certificados
