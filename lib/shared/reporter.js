// ---------------------------------------------------------------------------
// Reporter — how managers report progress. The I/O layer (a command) creates
// one and passes it down; managers report through it and never touch the
// console themselves.
// ---------------------------------------------------------------------------

function createConsoleReporter({ isVerbose = false } = {}) {
  return {
    // A full line (empty string → blank line).
    line: (text = '') => console.log(text),
    // Start of a line that a later line() completes ("  corporate: downloading... " + "done").
    partial: (text) => process.stdout.write(text),
    // A line on stderr (hints that accompany a failure).
    error: (text) => console.error(text),
    // A line shown only with --verbose.
    detail: (text) => { if (isVerbose) console.log(text); },
    isVerbose,
  };
}

module.exports = { createConsoleReporter };
