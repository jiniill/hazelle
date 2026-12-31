import { Hint, Tag } from '../ui';
import { scopeTag, type SCOPE } from './words';

export function ScopeTag({ scope, help }: { scope: keyof typeof SCOPE; help?: string }) {
  const { label, tone } = scopeTag(scope);
  return (
    <>
      <Tag tone={tone}>{label}</Tag>
      {help && <Hint label={label}>{help}</Hint>}
    </>
  );
}
