/**
 * server/json5-subset.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Non-executing parser for the JSON5 subset used by `fixtures/*.json5`.
 *
 * PR-R1.4 (safe template/config parsing): this module replaces the
 * previous `new Function('return (' + objectLiteral + ');')()` evaluation
 * in server/config-loader.mjs. The old path executed the file text as
 * JavaScript, so a config file containing e.g. `}; process.exit(1); ({`
 * (or any other expression statement) would RUN arbitrary code at load
 * time. This parser never evaluates anything: it tokenizes and builds
 * plain data values, so hostile input can only ever fail with a parse
 * error.
 *
 * Security properties:
 *   • No `eval`, `new Function`, `vm`, or indirect evaluation anywhere.
 *   • Object keys are defined with `Object.defineProperty`, so a
 *     `__proto__` key becomes an ordinary own property instead of
 *     mutating the prototype (no prototype-pollution primitive).
 *   • Values are strictly limited to objects, arrays, strings, numbers,
 *     booleans, and null. Parentheses, function bodies, operators, and
 *     any expression syntax are rejected by the grammar itself.
 *   • Trailing content after the top-level value is rejected, so
 *     `{...} ; process.exit(1)` style payloads cannot hide extra
 *     statements after a valid object.
 *   • Nesting depth is bounded (`MAX_DEPTH`) so a deeply-nested payload
 *     cannot exhaust the call stack.
 *
 * Supported subset (the exact JSON5 surface `fixtures/*.json5` use):
 *   • `//` line comments and `/* block comments *​/`
 *   • unquoted identifier keys, plus single- and double-quoted keys
 *   • single- and double-quoted strings with the common JSON5 escapes
 *   • integers, decimals, and exponent numbers (negative allowed)
 *   • `true`, `false`, `null`
 *   • nested objects/arrays with trailing commas
 *
 * Intentionally NOT supported (rejected with a parse error): hex /
 * leading-plus numbers, single-quote-less multiline strings, identifier
 * values, arithmetic, and anything else that is not plain data.
 */

// Nesting depth cap — the four canonical fixtures nest at most a handful
// of levels, so 256 is generous while keeping the stack bounded.
const MAX_DEPTH = 256;

function isWhitespace(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isDigit(ch) {
  return ch >= '0' && ch <= '9';
}

function isHex(ch) {
  return isDigit(ch) || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F');
}

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
}

function isIdentPart(ch) {
  return isIdentStart(ch) || isDigit(ch);
}

class Parser {
  constructor(text, fileLabel) {
    this.text = text;
    this.pos = 0;
    this.fileLabel = fileLabel;
  }

  atEnd() {
    return this.pos >= this.text.length;
  }

  peek() {
    return this.text[this.pos];
  }

  error(message) {
    return new SyntaxError(
      `${this.fileLabel}: JSON5 parse error at offset ${this.pos}: ${message}`
    );
  }

  // Skip whitespace and both comment forms. Throws on unterminated block
  // comments so the parser never silently swallows malformed input.
  skipTrivia() {
    for (;;) {
      const ch = this.peek();
      if (ch === undefined) return;
      if (isWhitespace(ch)) {
        this.pos += 1;
        continue;
      }
      if (ch === '/' && this.text[this.pos + 1] === '/') {
        while (!this.atEnd() && this.peek() !== '\n') this.pos += 1;
        continue;
      }
      if (ch === '/' && this.text[this.pos + 1] === '*') {
        const end = this.text.indexOf('*/', this.pos + 2);
        if (end === -1) throw this.error('unterminated block comment');
        this.pos = end + 2;
        continue;
      }
      return;
    }
  }

  parseValue(depth) {
    if (depth > MAX_DEPTH) {
      throw this.error(`nesting exceeds the supported depth of ${MAX_DEPTH}`);
    }
    this.skipTrivia();
    if (this.atEnd()) throw this.error('unexpected end of input');
    const ch = this.peek();
    if (ch === '{') return this.parseObject(depth);
    if (ch === '[') return this.parseArray(depth);
    if (ch === '"' || ch === "'") return this.parseString();
    if (ch === '-' || isDigit(ch)) return this.parseNumber();
    if (ch === 't' || ch === 'f' || ch === 'n') return this.parseKeyword();
    throw this.error(`unexpected character ${JSON.stringify(ch)}`);
  }

  parseObject(depth) {
    this.pos += 1; // consume '{'
    const obj = {};
    this.skipTrivia();
    if (this.peek() === '}') {
      this.pos += 1;
      return obj;
    }
    for (;;) {
      this.skipTrivia();
      let key;
      const ch = this.peek();
      if (ch === '"' || ch === "'") {
        key = this.parseString();
      } else if (isIdentStart(ch)) {
        key = this.parseIdentifier();
      } else {
        throw this.error('expected an object key (string or identifier)');
      }
      this.skipTrivia();
      if (this.peek() !== ':') throw this.error(`expected ':' after object key`);
      this.pos += 1;
      const value = this.parseValue(depth + 1);
      // defineProperty (not `obj[key] = value`) so a literal `__proto__`
      // key becomes a plain own property instead of a prototype setter.
      Object.defineProperty(obj, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      this.skipTrivia();
      const next = this.peek();
      if (next === ',') {
        this.pos += 1;
        this.skipTrivia();
        if (this.peek() === '}') {
          this.pos += 1;
          return obj; // trailing comma
        }
        continue;
      }
      if (next === '}') {
        this.pos += 1;
        return obj;
      }
      throw this.error(`expected ',' or '}' in object`);
    }
  }

  parseArray(depth) {
    this.pos += 1; // consume '['
    const arr = [];
    this.skipTrivia();
    if (this.peek() === ']') {
      this.pos += 1;
      return arr;
    }
    for (;;) {
      arr.push(this.parseValue(depth + 1));
      this.skipTrivia();
      const next = this.peek();
      if (next === ',') {
        this.pos += 1;
        this.skipTrivia();
        if (this.peek() === ']') {
          this.pos += 1;
          return arr; // trailing comma
        }
        continue;
      }
      if (next === ']') {
        this.pos += 1;
        return arr;
      }
      throw this.error(`expected ',' or ']' in array`);
    }
  }

  parseIdentifier() {
    const start = this.pos;
    while (!this.atEnd() && isIdentPart(this.peek())) this.pos += 1;
    return this.text.slice(start, this.pos);
  }

  parseString() {
    const quote = this.peek();
    this.pos += 1;
    let out = '';
    for (;;) {
      if (this.atEnd()) throw this.error('unterminated string');
      const ch = this.text[this.pos];
      if (ch === quote) {
        this.pos += 1;
        return out;
      }
      if (ch === '\n' || ch === '\r') {
        throw this.error('unescaped newline in string');
      }
      if (ch === '\\') {
        this.pos += 1;
        const esc = this.text[this.pos];
        if (esc === undefined) throw this.error('unterminated escape sequence');
        switch (esc) {
          case '"':
          case "'":
          case '\\':
          case '/':
            out += esc;
            this.pos += 1;
            break;
          case 'b': out += '\b'; this.pos += 1; break;
          case 'f': out += '\f'; this.pos += 1; break;
          case 'n': out += '\n'; this.pos += 1; break;
          case 'r': out += '\r'; this.pos += 1; break;
          case 't': out += '\t'; this.pos += 1; break;
          case 'v': out += '\v'; this.pos += 1; break;
          case '0': out += '\0'; this.pos += 1; break;
          case 'x':
            out += this.parseHexPair();
            break;
          case 'u':
            out += this.parseUnicodeEscape();
            break;
          case '\n':
            this.pos += 1; // escaped line continuation
            break;
          case '\r':
            this.pos += 1;
            if (this.peek() === '\n') this.pos += 1;
            break;
          default:
            throw this.error(`unsupported escape sequence \\${esc}`);
        }
        continue;
      }
      out += ch;
      this.pos += 1;
    }
  }

  parseHexPair() {
    const hex = this.text.slice(this.pos + 1, this.pos + 3);
    if (hex.length !== 2 || !isHex(hex[0]) || !isHex(hex[1])) {
      throw this.error('invalid \\x escape');
    }
    this.pos += 3;
    return String.fromCharCode(parseInt(hex, 16));
  }

  parseUnicodeEscape() {
    const hex = this.text.slice(this.pos + 1, this.pos + 5);
    if (hex.length !== 4 || ![...hex].every(isHex)) {
      throw this.error('invalid \\u escape');
    }
    this.pos += 5;
    return String.fromCharCode(parseInt(hex, 16));
  }

  parseNumber() {
    const start = this.pos;
    if (this.peek() === '-') this.pos += 1;
    if (this.atEnd()) throw this.error('incomplete number');
    if (this.peek() === '0') {
      this.pos += 1;
      // Strict JSON number shape: leading zeros are rejected so `01`
      // cannot be confused with an octal/legacy integer.
      if (!this.atEnd() && isDigit(this.peek())) {
        throw this.error('leading zeros are not allowed');
      }
    } else if (this.peek() >= '1' && this.peek() <= '9') {
      while (!this.atEnd() && isDigit(this.peek())) this.pos += 1;
    } else if (this.peek() !== '.') {
      throw this.error('invalid number');
    }
    if (this.peek() === '.') {
      this.pos += 1;
      if (this.atEnd() || !isDigit(this.peek())) {
        throw this.error('expected a digit after the decimal point');
      }
      while (!this.atEnd() && isDigit(this.peek())) this.pos += 1;
    }
    if (this.peek() === 'e' || this.peek() === 'E') {
      this.pos += 1;
      if (this.peek() === '+' || this.peek() === '-') this.pos += 1;
      if (this.atEnd() || !isDigit(this.peek())) {
        throw this.error('expected a digit in the exponent');
      }
      while (!this.atEnd() && isDigit(this.peek())) this.pos += 1;
    }
    const raw = this.text.slice(start, this.pos);
    const value = Number(raw);
    if (!Number.isFinite(value)) throw this.error(`number out of range: ${raw}`);
    return value;
  }

  parseKeyword() {
    const rest = this.text.slice(this.pos, this.pos + 5);
    if (rest.startsWith('true')) {
      this.pos += 4;
      return true;
    }
    if (rest.startsWith('false')) {
      this.pos += 5;
      return false;
    }
    if (rest.startsWith('null')) {
      this.pos += 4;
      return null;
    }
    throw this.error('invalid literal');
  }
}

/**
 * Parse a JSON5-subset document into plain data. Throws SyntaxError with
 * a file label on any malformed or unsupported syntax.
 *
 * @param {string} text - JSON5-subset source text.
 * @param {string} [fileLabel] - Human-readable source label used in errors.
 * @returns {*} Plain data value (object/array/string/number/boolean/null).
 */
export function parseJson5Subset(text, fileLabel = '<string>') {
  if (typeof text !== 'string') {
    throw new SyntaxError(`${fileLabel}: expected string input`);
  }
  const parser = new Parser(text, fileLabel);
  const value = parser.parseValue(0);
  parser.skipTrivia();
  if (!parser.atEnd()) {
    // Reject trailing content so `{...} ; process.exit(1)` style payloads
    // cannot smuggle statements after a valid top-level value.
    throw parser.error('unexpected trailing content after the top-level value');
  }
  return value;
}

export { MAX_DEPTH };
