import { useState } from 'react';
import { Sheet } from '../../../components/pixel/Sheet.jsx';
import { Icon } from '../../../components/pixel/Icon.jsx';
import trashSvg from 'pixelarticons/svg/trash.svg?raw';
import { PLACES, parseDraft } from './plan.js';

const newId = () => Math.random().toString(36).slice(2);
const newStep = () => ({ id: newId(), name: '', where: 'oven', minutes: '' });
export const newDraft = () => ({ id: newId(), name: '', finish: 0, steps: [newStep()] });

/** Adds or edits a dish; `initial` is a dish or a `newDraft()`. `onDelete` is left out for a dish not yet added. */
export const DishSheet = ({ title, initial, onSave, onDelete, onClose }) => {
  const [draft, setDraft] = useState(initial);
  const dish = parseDraft(draft);

  const change = (fields) => setDraft((d) => ({ ...d, ...fields }));
  const changeStep = (id, fields) => change({ steps: draft.steps.map((s) => (s.id === id ? { ...s, ...fields } : s)) });

  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="flex flex-col gap-3 min-h-0"
        onSubmit={(e) => {
          e.preventDefault();
          if (dish) onSave(dish);
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="label">Dish</span>
          <input autoFocus className="pixel-field" placeholder="Roast potatoes" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
        </label>

        <span className="label">Steps, in order</span>
        <ol className="flex flex-col gap-3 min-h-0 overflow-y-auto">
          {draft.steps.map((step, i) => (
            <li key={step.id} className="flex flex-wrap items-center gap-2">
              <input
                className="pixel-field w-full"
                placeholder="Name, e.g. Parboil (optional)"
                aria-label={`Step ${i + 1} name`}
                value={step.name}
                onChange={(e) => changeStep(step.id, { name: e.target.value })}
              />
              <input
                type="number" inputMode="numeric" min="1" max="2880" step="1"
                className="pixel-field w-20"
                aria-label={`Step ${i + 1} minutes`}
                value={step.minutes}
                onChange={(e) => changeStep(step.id, { minutes: e.target.value })}
              />
              <span className="label">min</span>
              <select
                className="pixel-field flex-1 min-w-0"
                aria-label={`Step ${i + 1} place`}
                value={step.where}
                onChange={(e) => changeStep(step.id, { where: e.target.value })}
              >
                {PLACES.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
              <button
                type="button"
                className="pixel-icon-button"
                data-variant="danger"
                aria-label={`Remove step ${i + 1}`}
                disabled={draft.steps.length === 1}
                onClick={() => change({ steps: draft.steps.filter((s) => s.id !== step.id) })}
              >
                <Icon svg={trashSvg} className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="pixel-button w-fit" onClick={() => change({ steps: [...draft.steps, newStep()] })}>Add step</button>

        <div className="flex items-center gap-2 pt-2">
          <button className="pixel-button" data-variant="primary" disabled={!dish}>Save</button>
          {!dish && <span className="label opacity-60">Needs a name and whole minutes</span>}
          {onDelete && <button type="button" className="pixel-button ml-auto" data-variant="danger" onClick={onDelete}>Delete</button>}
        </div>
      </form>
    </Sheet>
  );
};
