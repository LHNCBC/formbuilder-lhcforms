import mimeDb from 'mime-db';

/**
 * Validate a MIME type against the bundled IANA registry entries and check optional parameter syntax.
 * @param mimeType - Value to validate as a MIME type string, optionally including semicolon-separated parameters.
 * @returns True when the value is a string with a registered media type and valid parameter syntax, or false otherwise.
 */
export function isValidMimeType(mimeType: unknown): boolean {
  if(typeof mimeType !== 'string') {
    return false;
  }
  const value = mimeType.trim();

  // Separate the base `type/subtype` (the "essence") from any parameters. The essence is a
  // `token "/" token` and can never contain ';', so the first ';' always delimits it.
  const semicolon = value.indexOf(';');
  const essence = (semicolon === -1 ? value : value.slice(0, semicolon)).trim().toLowerCase();

  // The essence must be a real, IANA-registered media type (BCP 13). mime-db validates both its
  // format and registration, so no separate essence format check is needed.
  if(mimeDb[essence]?.source !== 'iana') {
    return false;
  }
  if(semicolon === -1) {
    return true; // No parameters to validate.
  }

  // Parameters are present. mime-db cannot validate these (it is keyed only by the essence), so
  // check their syntax explicitly: 1*( OWS ";" OWS token "=" ( token / quoted-string ) ).
  const token = "[A-Za-z0-9!#$%&'*+.^_`|~-]+";                 // RFC 7230 token: 1*tchar
  const quotedString = '"(?:[^"\\\\]|\\\\.)*"';                // RFC 7230 quoted-string
  const parameterList = new RegExp('^(?:\\s*;\\s*' + token + '=(?:' + token + '|' + quotedString + '))+$');
  return parameterList.test(value.slice(semicolon));
}
