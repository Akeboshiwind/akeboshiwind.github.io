import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useLocalStorage } from '../../../lib/useLocalStorage.js';
import { DishSheet, newDraft } from './DishSheet.jsx';
import { Timeline } from './Timeline.jsx';
import { COOKERS, EMPTY_PLAN, EXAMPLE_PLAN, clock, parseClock, parsePlan, peak } from './plan.js';

const PREFIX = 'christmas-cooking_';

const Summary = ({ plan: { dinner, dishes } }) => {
  const busiest = peak(dishes);
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <p className="pixel-num text-heading">
        {busiest.count > 0
          ? `Busiest: ${busiest.count} at once, ${clock(dinner + busiest.start)}–${clock(dinner + busiest.end)}`
          : 'Nothing cooking yet'}
      </p>
      <ul className="label flex flex-wrap gap-x-4 gap-y-1">
        {COOKERS.map(({ id, name, fill }) => (
          <li key={id} className="flex items-center gap-2">
            <span className="pixel-block w-4 h-4" data-fill={fill} aria-hidden="true" />
            {name}: max {peak(dishes, id).count}
          </li>
        ))}
      </ul>
    </div>
  );
};

export function App() {
  const [plan, setPlan] = useLocalStorage('plan', EMPTY_PLAN, { prefix: PREFIX, parse: parsePlan });
  const [editing, setEditing] = useState(null);
  const close = useCallback(() => setEditing(null), []);
  const { dinner, dishes } = plan;
  const isNew = editing && !dishes.some(({ id }) => id === editing.id);

  const setDishes = (update) => setPlan((p) => ({ ...p, dishes: update(p.dishes) }));
  const save = (dish) => {
    setDishes((all) => (isNew ? [...all, dish] : all.map((d) => (d.id === dish.id ? dish : d))));
    close();
  };
  const remove = () => {
    setDishes((all) => all.filter((d) => d.id !== editing.id));
    close();
  };
  const move = (id, finish) => setDishes((all) => all.map((d) => (d.id === id ? { ...d, finish } : d)));
  const clear = () => { if (window.confirm('Remove every dish?')) setDishes(() => []); };

  return (
    <main className="w-full max-w-[1400px] mx-auto flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="page-title">Christmas Cooking Planner</h1>
        <p className="page-sub">Add each dish, then drag the bars left and right until the stack at the bottom is low enough to cope with.</p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 mr-2">
          <span className="label">Dinner at</span>
          <input
            type="time"
            className="pixel-field"
            value={clock(dinner)}
            onChange={(e) => {
              const time = parseClock(e.target.value);
              if (time !== null) setPlan((p) => ({ ...p, dinner: time }));
            }}
          />
        </label>
        <button className="pixel-button" data-variant="primary" onClick={() => setEditing(newDraft())}>Add dish</button>
        {dishes.length > 0 && <button className="pixel-button" data-variant="danger" onClick={clear}>Clear</button>}
      </div>

      {dishes.length > 0 ? (
        <>
          <Summary plan={plan} />
          <Timeline plan={plan} onMove={move} onEdit={setEditing} />
        </>
      ) : (
        <div className="pixel-panel p-6 flex flex-col items-start gap-3">
          <p>No dishes yet. Each one can have several steps, such as parboil, roast and rest.</p>
          <button className="pixel-button" onClick={() => setPlan((p) => ({ ...p, dishes: EXAMPLE_PLAN.dishes }))}>Load an example dinner</button>
        </div>
      )}

      {editing && (
        <DishSheet
          key={editing.id}
          title={isNew ? 'Add a dish' : 'Edit dish'}
          initial={editing}
          onSave={save}
          onDelete={isNew ? undefined : remove}
          onClose={close}
        />
      )}
    </main>
  );
}

const mount = document.getElementById('app');
if (mount) createRoot(mount).render(<App />);
