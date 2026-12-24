import { LEVELS } from '../lib/skills';

// One row per skill question with four choices. value = { [paramId]: level }. flagNew marks unanswered questions.
export default function SkillPicker({ params, value, onChange, flagNew = false }) {
  return (
    <div className="stack skills">
      {params.map((p) => (
        <div key={p.id} className="skill-q">
          <p className="skill-name">{p.name}{flagNew && value[p.id] === undefined && <span className="badge warn">New</span>}</p>
          <div className="skill-opts" role="group" aria-label={p.name}>
            {LEVELS.map((l) => (
              <button type="button" key={l.v} aria-pressed={value[p.id] === l.v} className={value[p.id] === l.v ? 'pill on' : 'pill'} onClick={() => onChange({ ...value, [p.id]: l.v })}>{l.label}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
