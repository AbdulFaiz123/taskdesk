// The agent's step list (Claude Code's TaskCreate/TaskUpdate, rules in plan.ts): one line above the reply box while
// steps are open (a click shows them all), and the whole list in the details panel. Both only from two steps on.
import { useState } from 'react';
import { I } from './icons.tsx';
import { planHead, stepText, type PlanItem } from './plan.ts';

const OPEN_KEY = 'stepsOpen';

function Mark({ p }: { p: PlanItem }) {
  return <span className={`step-mark ${p.status}`}>{p.status === 'completed' ? <I.check /> : p.status === 'in_progress' ? <span className="spin sm" /> : null}</span>;
}

function StepRows({ plan }: { plan: PlanItem[] }) {
  return (
    <ol className="step-rows">
      {plan.map((p, i) => (
        <li key={`${p.id}-${i}`} className={p.status} data-testid="step">
          <Mark p={p} />
          <span className="step-text">{stepText(p)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Above the reply box: "Step 2 of 4 · Writing the README", a click opens the whole list (kept per device). */
export function StepStrip({ plan }: { plan: PlanItem[] }) {
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === '1');
  const { done, of, current, index } = planHead(plan);
  if (!current) return null;
  const toggle = () => {
    localStorage.setItem(OPEN_KEY, open ? '0' : '1');
    setOpen(!open);
  };
  return (
    <div className={`step-strip ${open ? 'open' : ''}`} data-testid="step-strip">
      <button type="button" className="step-head" aria-expanded={open} data-tip={open ? 'Hide the steps' : 'Show all steps'} onClick={toggle}>
        <Mark p={current} />
        <span className="step-count">
          Step {index + 1} of {of}
        </span>
        <span className="step-text">{stepText(current)}</span>
        <span className="step-done">{done} done</span>
        <span className={`chev ${open ? 'down' : ''}`}>
          <I.chevron />
        </span>
      </button>
      {open && <StepRows plan={plan} />}
    </div>
  );
}

/** The details panel's Steps section. */
export function StepsPanel({ plan }: { plan: PlanItem[] }) {
  const { done, of } = planHead(plan);
  return (
    <section className="steps" data-testid="steps-panel">
      <h3>
        Steps <span className="pcount">{done === of ? 'all done' : `${done} of ${of} done`}</span>
      </h3>
      <StepRows plan={plan} />
    </section>
  );
}
