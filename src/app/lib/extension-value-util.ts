import fhir from 'fhir/r4';

/** Keep primitive metadata paired with the selected Extension value[x] choice. */
export class ExtensionValueUtil {
  /**
   * Move the previous choice's companion to a primitive destination, or remove it
   * when the destination is a complex value or nested extensions. Callers identify
   * both fields before changing the selection; no scalar values are converted here.
   */
  static movePrimitiveMetadata(extension: fhir.Extension, previousField: string, field?: string): void {
    const metadata = extension[`_${previousField}`];
    Object.keys(extension).filter(key => /^_value[A-Z]/.test(key)).forEach(key => delete extension[key]);
    if (field && metadata !== undefined) extension[`_${field}`] = metadata;
  }
}
