export type WidgetValidationError = {
  code: string;
  originalMessage: string;
  modifiedMessage: string | null;
};

export type PatternMessage = {
  pattern: string;
  message: string;
};

export type ModifiedMessages = {
  PATTERN: PatternMessage[];
  [key: string]: string | null | PatternMessage[];
};

export const FHIR_TIME_PATTERN = '^([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\\.[0-9]+)?$';

export const DEFAULT_WIDGET_MODIFIED_MESSAGES: ModifiedMessages = {
  PATTERN: [
    {
      pattern: '^[A-Za-z0-9\\-\\.]{1,64}$',
      message: 'Only alphanumeric, hyphen and period characters are allowed in this field. Make sure any white space characters are not used.'
    },
    {
      pattern: '^\\S*$',
      message: 'Spaces and other whitespace characters are not allowed in this field.'
    },
    {
      pattern: '^[^\\s]+(\\s[^\\s]+)*$',
      message: 'Spaces are not allowed at the beginning or end.'
    },
    {
      pattern: '^([0-9]([0-9]([0-9][1-9]|[1-9]0)|[1-9]00)|[1-9]000)(-(0[1-9]|1[0-2])(-(0[1-9]|[1-2][0-9]|3[0-1]))?)?$',
      message: 'Valid format is yyyy-MM-dd.'
    },
    {
      pattern: '^([0-9]([0-9]([0-9][1-9]|[1-9]0)|[1-9]00)|[1-9]000)(-(0[1-9]|1[0-2])(-(0[1-9]|[1-2][0-9]|3[0-1])(T([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\\.[0-9]+)?(Z|(\\+|-)((0[0-9]|1[0-3]):[0-5][0-9]|14:00)))?)?)?$',
      message: 'Valid format is yyyy-MM-dd hh:mm:ss (AM|PM).'
    },
    {
      pattern: '^([0-9]([0-9]([0-9][1-9]|[1-9]0)|[1-9]00)|[1-9]000)-(0[1-9]|1[0-2])-(0[1-9]|[1-2][0-9]|3[0-1])T([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\\.[0-9]+)?(Z|(\\+|-)((0[0-9]|1[0-3]):[0-5][0-9]|14:00))$',
      message: 'Valid format is yyyy-MM-dd hh:mm:ss (AM|PM).'
    },
    {
      pattern: '^[1-9][0-9]*$',
      message: 'Enter an integer greater than 0.'
    },
    {
      pattern: '^[0]|([1-9][0-9]*)$',
      message: 'Enter an integer greater than or equal to 0.'
    },
    {
      pattern: FHIR_TIME_PATTERN,
      message: 'Valid format is HH:mm:ss, optionally followed by fractional seconds.'
    }
  ],
  MIN_LENGTH: null,
  MAX_LENGTH: null
};

type ErrorMappingOptions = {
  showEmptyError: boolean;
  errorFilter?: (error: any) => boolean;
};

export function getModifiedErrorForPatternMismatch(pattern: string, modifiedMessages: ModifiedMessages): string | null {
  const messageObj = modifiedMessages.PATTERN.find((el) => el.pattern === pattern);
  return messageObj ? messageObj.message : null;
}

/**
 * Map validation errors for one widget, keeping the first message for each displayed error code.
 *
 * @param errors - Field and parent schema errors reported for the widget.
 * @param modifiedMessages - Message overrides for validation codes and patterns.
 * @param options - Error filter and whether to show a required message for empty values.
 * @returns The messages to display, or null if no errors remain.
 */
export function mapWidgetErrors(
  errors: any[] | null | undefined,
  modifiedMessages: ModifiedMessages,
  options: ErrorMappingOptions
): WidgetValidationError[] | null {
  if (!errors?.length) {
    return null;
  }

  const mappedErrors = new Map<string, WidgetValidationError>();
  for (const error of errors) {
    if (options.errorFilter && !options.errorFilter(error)) {
      continue;
    }

    // Clearing a field can fail its pattern and leave a required property missing from the parent.
    const value = error.params?.[1];
    const isEmptyError = options.showEmptyError && (error.code === 'OBJECT_MISSING_REQUIRED_PROPERTY'
      || (typeof value === 'string' && !value.trim()));
    const code = isEmptyError ? 'EMPTY_ERROR' : error.code;
    if (mappedErrors.has(code)) {
      continue;
    }

    let modifiedMessage: string | null;
    if (isEmptyError) {
      modifiedMessage = 'This field is required.';
    } else if (code === 'PATTERN') {
      modifiedMessage = getModifiedErrorForPatternMismatch(error.params?.[0], modifiedMessages);
    } else {
      modifiedMessage = modifiedMessages[code] as string | null;
    }
    mappedErrors.set(code, {code, originalMessage: error.message, modifiedMessage});
  }

  return mappedErrors.size ? Array.from(mappedErrors.values()) : null;
}

export function hasInvalidParentTd(inputEl: HTMLElement): boolean {
  let el: HTMLElement | null = inputEl;
  while (el && el.tagName !== 'TD') {
    el = el.parentElement;
  }
  return !!el && el.classList.contains('invalid');
}

export function suppressInvalidInputValue(
  event: Event,
  setValue: (value: any) => void,
  parentTdInvalidValue: any
): void {
  const inputEl = event.target as HTMLInputElement;
  if (inputEl.classList.contains('ng-invalid')) {
    setValue(null);
  } else if (hasInvalidParentTd(inputEl)) {
    inputEl.value = '';
    setValue(parentTdInvalidValue);
  }
}
