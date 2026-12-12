// Walk JSON values without decoding unselected strings or returning their contents.
export function visitJsonMembers(source, visit) {
  const tokens = source.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g);
  let token;
  const advance = () => { token = tokens.next().value?.[0]; };
  advance();

  function skip() {
    if (token === undefined) throw new SyntaxError("Incomplete JSON");
    let depth = 0;
    do {
      if (token === "{" || token === "[") depth += 1;
      if (token === "}" || token === "]") depth -= 1;
      advance();
    } while (depth > 0 && token !== undefined);
    if (depth !== 0) throw new SyntaxError("Incomplete JSON collection");
  }

  function readMembers(visitor) {
    if (token !== "{") {
      skip();
      return;
    }
    advance();
    while (token !== "}") {
      if (!token?.startsWith('"')) throw new SyntaxError("Invalid JSON member");
      const key = JSON.parse(token);
      advance();
      if (token !== ":") throw new SyntaxError("Invalid JSON member");
      advance();
      if (visitor(key, token, readMembers) !== true) skip();
      if (token === "}") break;
      if (token !== ",") throw new SyntaxError("Invalid JSON object");
      advance();
    }
    advance();
  }
  readMembers(visit);
  if (token !== undefined) throw new SyntaxError("Unexpected JSON content");
}
