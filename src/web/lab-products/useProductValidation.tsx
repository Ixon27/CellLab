import { useId, useLayoutEffect, useState } from 'react';
import { ProductInputError } from '../../shared/lab-products';

/** Validate with the same rules as the API, then focus and describe the exact field, including ingredient rows. */
export function useProductValidation() {
  const [issue, setIssue] = useState<ProductInputError | null>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (issue) document.getElementById(`${id}-${issue.field}`)?.focus();
  }, [issue, id]);
  function read<T>(validate: (raw: unknown) => T, input: T): T | null {
    try {
      const valid = validate(input);
      setIssue(null);
      return valid;
    } catch (e) {
      if (!(e instanceof ProductInputError)) throw e;
      setIssue(e);
      return null;
    }
  }
  function field(name: string) {
    const invalid = issue?.field === name;
    return { id: `${id}-${name}`, name, 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? id : undefined };
  }
  function message(name: string) {
    return issue?.field === name && <span id={id} role="alert" className="mt-1 block text-[12.5px] text-danger">{issue.message}</span>;
  }
  return { read, field, message, clear: () => setIssue(null) };
}
