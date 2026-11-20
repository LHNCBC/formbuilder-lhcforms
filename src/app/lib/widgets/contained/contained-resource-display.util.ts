import {AttachmentUtil} from '../../attachment-util';

/** Cached Binary sizes, so that table change detection does not rescan large data. */
const binaryByteSizeCache = new WeakMap<object, {data: string, size: number}>();

/**
 * Get the decoded size of a Binary's base64 data, ignoring whitespace. The data is not
 * validated, and the size is cached per resource and data string, so that this is cheap
 * enough for table cells.
 *
 * @param resource - Binary resource.
 * @returns Size in bytes, or null when the Binary has no data.
 */
export function getBinaryByteSize(resource: any): number | null {
  const data = resource?.data;
  if(typeof data !== 'string' || !data.length) {
    return null;
  }
  const cached = binaryByteSizeCache.get(resource);
  if(cached?.data === data) {
    return cached.size;
  }
  const size = AttachmentUtil.base64ByteLength(data.replace(/\s/g, ''));
  binaryByteSizeCache.set(resource, {data, size});
  return size;
}

/**
 * Derive a short display string from common fields without assuming a resource-specific schema.
 * A Binary is shown with its content type and size, e.g. "image/png, 12.4 KB".
 *
 * @param resource - FHIR resource or search-result summary.
 * @returns Human-readable display text.
 */
export function getContainedResourceDisplay(resource: any): string {
  if(resource?.resourceType === 'Binary') {
    const size = getBinaryByteSize(resource);
    return [
      typeof resource.contentType === 'string' ? resource.contentType : '',
      size === null ? '' : AttachmentUtil.formatByteSize(size)
    ].filter(Boolean).join(', ');
  }
  if(typeof resource?.title === 'string' && resource.title.trim()) {
    return resource.title;
  }
  if(typeof resource?.name === 'string' && resource.name.trim()) {
    return resource.name;
  }
  const name = Array.isArray(resource?.name) ? resource.name[0] : null;
  if(name) {
    const humanName = name.text || [...(name.given || []), name.family].filter(Boolean).join(' ');
    if(humanName) {
      return humanName;
    }
  }
  for(const value of [resource?.description, resource?.url, resource?.status]) {
    if(typeof value === 'string' && value.trim()) {
      return value;
    }
  }
  if(resource?.code?.text) {
    return resource.code.text;
  }
  const codingDisplay = resource?.code?.coding?.find((coding) => coding.display)?.display;
  return codingDisplay || '';
}
