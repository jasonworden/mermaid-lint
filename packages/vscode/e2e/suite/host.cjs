const vscode = require('vscode');

// The suites run alongside each other, each opening editors and setting off
// its own provider requests, and the host cancels a request it is still
// answering when a newer one supersedes it. `executeCommand` then rejects
// with a `Canceled` error, which nothing in the test caused. Ask again, a few
// times, after a short pause; any other error is a real failure.
async function executeCommand(command, ...args) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await vscode.commands.executeCommand(command, ...args);
    } catch (err) {
      if (!isCanceled(err) || attempt >= 10) throw err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

function isCanceled(err) {
  return err?.name === 'Canceled' || err?.message === 'Canceled';
}

module.exports = { executeCommand };
