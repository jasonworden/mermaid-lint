// SPIKE (#229, #184): a test-only LSP client. It starts whichever language
// server SPIKE_SERVER_ENTRY names (upstream's, or upstream's with mermaid-lint's
// rules added) for Mermaid and Markdown documents, with the Markdown opt-in.
const { LanguageClient } = require('vscode-languageclient/node');

let client;

exports.activate = async () => {
  client = new LanguageClient(
    'mermaid13',
    'Mermaid 13 language server',
    {
      command: process.env.SPIKE_NODE,
      args: [process.env.SPIKE_SERVER_ENTRY, '--stdio'],
    },
    {
      documentSelector: [{ language: 'mermaid' }, { language: 'markdown' }],
      initializationOptions: { mermaid: { markdown: true } },
    },
  );
  await client.start();
};

exports.deactivate = () => client?.stop();
