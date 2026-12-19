import { useApp } from '../../store/AppStore';
import type { MemberId } from '../../types';

/** A member's name that opens their person sheet; plain bold text when they aren't in People (you, or unknown). */
export function PersonName({ name, memberId }: { name: string; memberId?: MemberId }) {
  const { members, personForMember, openPerson } = useApp();
  const member = memberId !== undefined ? members.find((m) => String(m.id) === String(memberId)) : members.find((m) => m.name === name);
  const person = member ? personForMember(member.id) : undefined;
  return person ? (
    <button type="button" className="personLink" onClick={() => openPerson(person.id)} aria-label={`Open ${name}`}>
      {name}
    </button>
  ) : (
    <b style={{ color: 'var(--ink)', fontWeight: 600 }}>{name}</b>
  );
}
