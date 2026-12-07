import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';
import { App } from './app.jsx';
import { WORLD } from './canvas.js';

const noop = () => {};
const fakeContext = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 0 }) : noop), set: () => true });
// One CSS px per centimetre of the plan.
const PX = 100;

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeContext);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: WORLD.width * PX, height: WORLD.height * PX });
  HTMLCanvasElement.prototype.setPointerCapture = noop;
  let pictures = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => `data:image/png;base64,${++pictures}`);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const at = (x, y) => ({ clientX: x * PX, clientY: y * PX, pointerId: 1 });
const click = (canvas, x, y) => {
  fireEvent.pointerDown(canvas, at(x, y));
  fireEvent.pointerUp(canvas, at(x, y));
};
const drawSquareRoom = () => {
  const canvas = screen.getByLabelText('Room plan');
  [[1, 1], [5, 1], [5, 5], [1, 5], [1, 1]].forEach(([x, y]) => click(canvas, x, y));
  return canvas;
};
const placeSensor = (canvas) => {
  fireEvent.click(screen.getByRole('button', { name: 'Sensor' }));
  fireEvent.pointerDown(canvas, at(3, 1));
  fireEvent.pointerMove(canvas, at(3, 3));
  fireEvent.pointerUp(canvas, at(3, 3));
};
const planBox = () => screen.getByLabelText('Room plan').closest('.pixel-bleed');
const total = () => screen.getByText('Score').closest('h2').nextElementSibling.textContent;
const stored = () => JSON.parse(localStorage.getItem('room-sensors_plan'));

describe('Room Sensors', () => {
  test('asks for a room before anything can go in it', () => {
    render(<App />);
    expect(screen.getByText('Close a room to score it.')).toBeTruthy();
    ['Furniture', 'Door', 'Seat', 'Sensor'].forEach((tool) => expect(screen.getByRole('button', { name: tool }).disabled).toBe(true));
  });

  test('the plan sits right under the tools, with no instructions between them, whichever drawing tool is chosen', () => {
    render(<App />);
    drawSquareRoom();
    ['Room', 'Furniture', 'Door', 'Seat', 'Sensor'].forEach((tool) => {
      const button = screen.getByRole('button', { name: tool });
      fireEvent.click(button);
      expect(button.parentElement.nextElementSibling).toBe(planBox());
    });
  });

  test('under Select, what is selected sits between the tools and the plan, in a row kept while nothing is', () => {
    render(<App />);
    const canvas = drawSquareRoom();
    const button = screen.getByRole('button', { name: 'Select' });
    fireEvent.click(button);
    const row = button.parentElement.nextElementSibling;
    expect(row.nextElementSibling).toBe(planBox());
    expect(row.textContent).toBe('');
    click(canvas, 5, 3);
    expect(button.parentElement.nextElementSibling).toBe(row);
    expect(within(row).getByRole('group').getAttribute('aria-label')).toBe('Selected: Room');
  });

  test('the score is followed by its weights and then the saved plans, with no list of what is placed: the plan is where it is picked and changed', () => {
    render(<App />);
    placeSensor(drawSquareRoom());
    expect(screen.queryByText('Placed')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    const heading = screen.getByText('Score').closest('h2');
    const page = [...heading.parentElement.children];
    const saved = screen.getByText('Saved').closest('h2');
    expect(page.slice(page.indexOf(heading) + 1, page.indexOf(saved))).toEqual([
      heading.nextElementSibling,
      screen.getByRole('table'),
      screen.getByRole('group', { name: 'Weights' }),
    ]);
  });

  test('the plan is wider than the text column, but never taller than the screen', () => {
    render(<App />);
    expect(planBox()).toBeTruthy();
    expect(screen.getByLabelText('Room plan').style.maxWidth).toBe(`calc((100svh - 4rem) * ${WORLD.width / WORLD.height})`);
  });

  test('clicking back on the first corner closes the room, which no sensor yet sees', () => {
    render(<App />);
    drawSquareRoom();
    expect(screen.getByRole('button', { name: 'Sensor' }).disabled).toBe(false);
    expect(total()).toBe('0%');
  });

  describe('drawing anything returns to Select', () => {
    const pressed = (name) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
    const choose = (name) => fireEvent.click(screen.getByRole('button', { name }));
    const dragOn = (canvas, from, to) => {
      fireEvent.pointerDown(canvas, at(...from));
      fireEvent.pointerMove(canvas, at(...to));
      fireEvent.pointerUp(canvas, at(...to));
    };

    test('a room, closed by clicking the first corner', () => {
      render(<App />);
      drawSquareRoom();
      expect([pressed('Room'), pressed('Select')]).toEqual(['false', 'true']);
    });

    test('a room, closed with Close room', () => {
      render(<App />);
      const canvas = screen.getByLabelText('Room plan');
      [[1, 1], [5, 1], [5, 5]].forEach(([x, y]) => click(canvas, x, y));
      expect(pressed('Room')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: 'Close room' }));
      expect([pressed('Room'), pressed('Select')]).toEqual(['false', 'true']);
    });

    test('a room, closed in place of another', () => {
      render(<App />);
      drawSquareRoom();
      choose('Room');
      drawSquareRoom();
      expect([pressed('Room'), pressed('Select')]).toEqual(['false', 'true']);
    });

    test('a room, closed after Clear, with nothing selected', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      click(canvas, 5, 3);
      expect(screen.getByRole('group', { name: 'Selected: Room' })).toBeTruthy();
      choose('Clear');
      drawSquareRoom();
      expect(pressed('Select')).toBe('true');
      expect(screen.queryByRole('group', { name: /^Selected/ })).toBeNull();
    });

    test('but with no room, Room stays the tool', () => {
      render(<App />);
      drawSquareRoom();
      choose('Clear');
      expect([pressed('Room'), pressed('Select')]).toEqual(['true', 'false']);
    });

    test.each([
      ['furniture', 'Furniture', (canvas) => dragOn(canvas, [2, 2], [3, 3]), () => stored().furniture],
      ['a door', 'Door', (canvas) => click(canvas, 3, 5), () => [stored().door]],
      ['a seat', 'Seat', (canvas) => click(canvas, 3, 3), () => stored().seats],
      ['a sensor', 'Sensor', (canvas) => dragOn(canvas, [3, 1], [3, 3]), () => stored().sensors],
    ])('%s, placed', (_, tool, draw, placed) => {
      render(<App />);
      const canvas = drawSquareRoom();
      choose(tool);
      draw(canvas);
      expect(placed()).toHaveLength(1);
      expect([pressed(tool), pressed('Select')]).toEqual(['false', 'true']);
      expect(screen.queryByRole('group', { name: /^Selected/ })).toBeNull();
    });

    test.each([
      ['furniture smaller than the grid', 'Furniture', (canvas) => dragOn(canvas, [2, 2], [2.1, 2.1])],
      ['a seat outside the room', 'Seat', (canvas) => click(canvas, 7, 3)],
    ])('but not %s, which places nothing', (_, tool, draw) => {
      render(<App />);
      const canvas = drawSquareRoom();
      choose(tool);
      const before = stored();
      draw(canvas);
      expect(stored()).toEqual(before);
      expect(pressed(tool)).toBe('true');
    });

    test('but not a door on a wall too short for it, which places nothing', () => {
      render(<App />);
      const canvas = screen.getByLabelText('Room plan');
      [[1, 1], [5, 1], [5, 1.5], [1, 1.5], [1, 1]].forEach(([x, y]) => click(canvas, x, y));
      choose('Door');
      click(canvas, 5.1, 1.25);
      expect(stored().door).toBeNull();
      expect(pressed('Door')).toBe('true');
    });
  });

  test('a sensor on a wall, aimed into the room, scores what it sees', () => {
    render(<App />);
    const canvas = drawSquareRoom();
    placeSensor(canvas);
    expect(total()).not.toBe('0%');
    const roomRow = within(screen.getByRole('table')).getByText('Room').closest('tr');
    expect(roomRow.textContent).not.toContain('0%');
  });

  describe('weighting the score', () => {
    const weights = () => within(screen.getByRole('group', { name: 'Weights' }));

    test('a slider per part, labelled with its weight, changes the total', () => {
      render(<App />);
      placeSensor(drawSquareRoom());
      const before = total();
      const room = weights().getByRole('slider', { name: 'Room 0.30' });
      ['People 0.25', 'People from the front 0.20', 'By the door, open 0.15', 'Outside the door, penalty 0.30'].forEach((name) =>
        expect(weights().getByRole('slider', { name })).toBeTruthy(),
      );
      expect(screen.getByRole('cell', { name: 'Outside the door, lower is better' })).toBeTruthy();
      fireEvent.change(room, { target: { value: '0' } });
      expect(stored().weights.room).toBe(0);
      expect(weights().getByRole('slider', { name: 'Room 0.00' })).toBe(room);
      expect(total()).not.toBe(before);
    });

    test('resets to the default weights', () => {
      render(<App />);
      drawSquareRoom();
      const reset = weights().getByRole('button', { name: 'Reset' });
      expect(reset.disabled).toBe(true);
      fireEvent.change(weights().getByRole('slider', { name: /^People 0/ }), { target: { value: '0.6' } });
      fireEvent.change(weights().getByRole('slider', { name: /^Outside/ }), { target: { value: '1' } });
      fireEvent.click(reset);
      expect(stored().weights).toEqual({ room: 0.3, people: 0.25, front: 0.2, door: 0.15, outside: 0.3 });
      expect(reset.disabled).toBe(true);
    });
  });

  describe('finding sensors', () => {
    test('waits for a room', () => {
      render(<App />);
      ['Find 1 sensor', 'Find 2 sensors'].forEach((name) => expect(screen.getByRole('button', { name }).disabled).toBe(true));
    });

    test.each([
      ['Find 1 sensor', 1],
      ['Find 2 sensors', 2],
    ])('%s replaces the sensors placed with what it finds', (name, count) => {
      render(<App />);
      placeSensor(drawSquareRoom());
      const placedByHand = total();
      fireEvent.click(screen.getByRole('button', { name }));
      expect(stored().sensors).toHaveLength(count);
      expect(Number.parseInt(total())).toBeGreaterThanOrEqual(Number.parseInt(placedByHand));
    });

    test('looks for sensors of the angle and range set beside the buttons, FP300 until changed', () => {
      render(<App />);
      drawSquareRoom();
      const search = within(screen.getByRole('group', { name: 'Search with' }));
      const angle = search.getByRole('slider', { name: /Angle/ });
      const range = search.getByRole('slider', { name: /Range/ });
      expect([angle.value, range.value]).toEqual(['120', '6']);
      fireEvent.change(angle, { target: { value: '60' } });
      fireEvent.change(range, { target: { value: '3' } });
      fireEvent.click(screen.getByRole('button', { name: 'Find 1 sensor' }));
      expect(stored().sensors.map(({ fovDegrees, range }) => [fovDegrees, range])).toEqual([[60, 3]]);
    });

    test('resets the angle and range set beside the buttons to an FP300', () => {
      render(<App />);
      const search = within(screen.getByRole('group', { name: 'Search with' }));
      const reset = search.getByRole('button', { name: 'Reset' });
      expect(reset.disabled).toBe(true);
      fireEvent.change(search.getByRole('slider', { name: /Angle/ }), { target: { value: '60' } });
      fireEvent.change(search.getByRole('slider', { name: /Range/ }), { target: { value: '3' } });
      fireEvent.click(reset);
      expect(stored().searchWith).toEqual({ fovDegrees: 120, range: 6 });
      expect(reset.disabled).toBe(true);
    });
  });

  describe('selecting on the plan', () => {
    const choose = (name) => fireEvent.click(screen.getByRole('button', { name }));
    const selected = () => screen.queryByRole('group', { name: /^Selected/ });
    const placeDoor = (canvas) => {
      choose('Door');
      click(canvas, 3, 5);
    };

    test('waits for a room', () => {
      render(<App />);
      expect(screen.getByRole('button', { name: 'Select' }).disabled).toBe(true);
    });

    test('picks what is clicked, and nothing where nothing is', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      click(canvas, 3, 1);
      expect(selected().getAttribute('aria-label')).toBe('Selected: Sensor 1');
      click(canvas, 3, 4);
      expect(selected()).toBeNull();
      click(canvas, 5, 3);
      expect(selected().getAttribute('aria-label')).toBe('Selected: Room');
    });

    test('reaches what is a few screen pixels from the pointer', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      fireEvent.pointerDown(canvas, { clientX: 3 * PX + 10, clientY: 1 * PX + 10, pointerId: 1 });
      expect(selected().getAttribute('aria-label')).toBe('Selected: Sensor 1');
    });

    test.each([
      ['with its button', () => choose('Delete')],
      ['with the Delete key', () => fireEvent.keyDown(screen.getByLabelText('Room plan'), { key: 'Delete' })],
      ['with the Backspace key, which Mac keyboards label delete', () => fireEvent.keyDown(screen.getByLabelText('Room plan'), { key: 'Backspace' })],
    ])('deletes the selection %s', (_, del) => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      click(canvas, 3, 1);
      del();
      expect(stored().sensors).toEqual([]);
      expect(total()).toBe('0%');
      expect(selected()).toBeNull();
    });

    test('keeps the room, which Clear removes', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      choose('Select');
      click(canvas, 1, 3);
      expect(within(selected()).queryByRole('button', { name: 'Delete' })).toBeNull();
      fireEvent.keyDown(canvas, { key: 'Delete' });
      expect(total()).toBe('0%');
    });

    test('flips a selected door on its hinge and its swing', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeDoor(canvas);
      choose('Select');
      click(canvas, 3, 5);
      const hung = () => [stored().door.hinge, stored().door.swing];
      expect(hung()).toEqual(['start', 'in']);
      fireEvent.click(within(selected()).getByRole('button', { name: 'Flip swing' }));
      expect(hung()).toEqual(['start', 'out']);
      fireEvent.click(within(selected()).getByRole('button', { name: 'Flip swing' }));
      expect(hung()).toEqual(['start', 'in']);
      fireEvent.click(within(selected()).getByRole('button', { name: 'Flip hinge' }));
      expect(hung()).toEqual(['end', 'in']);
    });

    test('makes selected furniture tall, or short again', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      choose('Furniture');
      fireEvent.pointerDown(canvas, at(2, 2));
      fireEvent.pointerMove(canvas, at(3, 3));
      fireEvent.pointerUp(canvas, at(3, 3));
      choose('Select');
      click(canvas, 2.5, 2.5);
      const tall = within(selected()).getByRole('checkbox', { name: 'Tall, blocks sensors' });
      const placed = () => stored().furniture[0].tall;
      expect([tall.checked, placed()]).toEqual([false, false]);
      fireEvent.click(tall);
      expect([tall.checked, placed()]).toEqual([true, true]);
      fireEvent.click(tall);
      expect([tall.checked, placed()]).toEqual([false, false]);
    });

    test("changes a selected sensor's angle and range, an FP300's until then", () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      click(canvas, 3, 1);
      const sensor = within(selected());
      const angle = sensor.getByRole('slider', { name: /Angle/ });
      const range = sensor.getByRole('slider', { name: /Range/ });
      expect([angle.value, range.value]).toEqual(['120', '6']);
      const before = total();
      fireEvent.change(angle, { target: { value: '60' } });
      fireEvent.change(range, { target: { value: '1' } });
      expect(sensor.getByText('Angle 60°')).toBeTruthy();
      expect(sensor.getByText('Range 1 m')).toBeTruthy();
      expect([stored().sensors[0].fovDegrees, stored().sensors[0].range]).toEqual([60, 1]);
      expect(total()).not.toBe(before);
    });

    test("resets a selected sensor's angle and range to an FP300's", () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      click(canvas, 3, 1);
      const sensor = within(selected());
      const reset = sensor.getByRole('button', { name: 'Reset' });
      expect(reset.disabled).toBe(true);
      fireEvent.change(sensor.getByRole('slider', { name: /Angle/ }), { target: { value: '60' } });
      fireEvent.click(reset);
      expect([stored().sensors[0].fovDegrees, stored().sensors[0].range]).toEqual([120, 6]);
      expect(reset.disabled).toBe(true);
    });

    test('lets go of what is removed some other way', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Sensor');
      fireEvent.pointerDown(canvas, at(1, 3));
      fireEvent.pointerMove(canvas, at(3, 3));
      fireEvent.pointerUp(canvas, at(3, 3));
      choose('Select');
      click(canvas, 1, 3);
      expect(selected().getAttribute('aria-label')).toBe('Selected: Sensor 2');
      choose('Find 1 sensor');
      expect(selected()).toBeNull();
    });

    test('lets go on choosing another tool', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      click(canvas, 3, 1);
      choose('Seat');
      choose('Select');
      expect(selected()).toBeNull();
    });
  });

  describe('dragging on the plan', () => {
    const choose = (name) => fireEvent.click(screen.getByRole('button', { name }));
    const size = () => {
      const { w, h } = stored().furniture[0];
      return [w, h];
    };
    const selected = () => screen.queryByRole('group', { name: /^Selected/ })?.getAttribute('aria-label');
    const furnish = () => {
      const canvas = drawSquareRoom();
      choose('Furniture');
      fireEvent.pointerDown(canvas, at(2, 2));
      fireEvent.pointerMove(canvas, at(3, 3));
      fireEvent.pointerUp(canvas, at(3, 3));
      choose('Select');
      return canvas;
    };

    test('moves furniture by its body, selecting it', () => {
      render(<App />);
      const canvas = furnish();
      fireEvent.pointerDown(canvas, at(2.5, 2.5));
      fireEvent.pointerMove(canvas, at(3.5, 3));
      fireEvent.pointerUp(canvas, at(3.5, 3));
      expect(size()).toEqual([1, 1]);
      click(canvas, 2.2, 2.2);
      expect(selected()).toBeUndefined();
      click(canvas, 3.8, 3.3);
      expect(selected()).toBe('Selected: Furniture 1');
    });

    test('resizes selected furniture by a corner', () => {
      render(<App />);
      const canvas = furnish();
      click(canvas, 2.5, 2.5);
      fireEvent.pointerDown(canvas, at(3, 3));
      fireEvent.pointerMove(canvas, at(4, 3.5));
      fireEvent.pointerUp(canvas, at(4, 3.5));
      expect(size()).toEqual([2, 1.5]);
    });

    test('changes the plan once, on letting go', () => {
      render(<App />);
      const canvas = furnish();
      const before = stored();
      click(canvas, 2.5, 2.5);
      fireEvent.pointerDown(canvas, at(3, 3));
      fireEvent.pointerMove(canvas, at(4, 3.5));
      fireEvent.pointerMove(canvas, at(4.5, 4));
      expect(stored()).toEqual(before);
      fireEvent.pointerUp(canvas, at(4.5, 4));
      expect(size()).toEqual([2.5, 2]);
    });

    const seat = () => {
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Seat');
      click(canvas, 3, 3);
      choose('Select');
      return canvas;
    };
    const dragOn = (canvas, from, to) => {
      fireEvent.pointerDown(canvas, at(...from));
      fireEvent.pointerMove(canvas, at(...to));
      fireEvent.pointerUp(canvas, at(...to));
    };
    const front = () => within(screen.getByRole('table')).getByText('People from the front').closest('tr').lastChild.textContent;

    test('moves a seat by its body, selecting it, and keeps it in the room', () => {
      render(<App />);
      const canvas = seat();
      dragOn(canvas, [3, 3], [2, 4]);
      dragOn(canvas, [2, 4], [6, 4]);
      click(canvas, 3, 3);
      expect(selected()).toBeUndefined();
      click(canvas, 2, 4);
      expect(selected()).toBe('Selected: Seat 1');
    });

    test('turns a selected seat by its facing handle', () => {
      render(<App />);
      const canvas = seat();
      expect(front()).toBe('100%');
      click(canvas, 3, 3);
      dragOn(canvas, [3, 2.4], [3, 4]);
      expect(front()).toBe('0%');
    });

    test('slides a sensor along the walls, round onto another, aimed into the room as it was', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      const before = total();
      dragOn(canvas, [3, 1], [4.9, 3]);
      expect(total()).toBe(before);
      click(canvas, 5, 3);
      expect(selected()).toBe('Selected: Sensor 1');
      click(canvas, 3, 1);
      expect(selected()).toBe('Selected: Room');
    });

    test('turns a selected sensor by its facing handle', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      click(canvas, 3, 1);
      dragOn(canvas, [3, 1.6], [3, 0.5]);
      expect(total()).toBe('0%');
    });

    test('slides the door along the walls', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      choose('Door');
      click(canvas, 3, 5);
      choose('Select');
      dragOn(canvas, [3, 5], [5.1, 3]);
      click(canvas, 5, 3);
      expect(selected()).toBe('Selected: Door');
      click(canvas, 3, 5);
      expect(selected()).toBe('Selected: Room');
    });

    test('moves a corner of the selected room, staying on Select', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      choose('Select');
      click(canvas, 5, 3);
      dragOn(canvas, [5, 5], [7, 5]);
      expect(screen.getByRole('button', { name: 'Select' }).getAttribute('aria-pressed')).toBe('true');
      click(canvas, 6, 3);
      expect(selected()).toBe('Selected: Room');
    });

    test('a drag let go of some other way changes nothing', () => {
      render(<App />);
      const canvas = furnish();
      fireEvent.pointerDown(canvas, at(2.5, 2.5));
      fireEvent.pointerMove(canvas, at(3.5, 3));
      fireEvent.pointerCancel(canvas, at(3.5, 3));
      click(canvas, 2.2, 2.2);
      expect(selected()).toBe('Selected: Furniture 1');
    });
  });

  describe('undoing and redoing', () => {
    const button = (name) => screen.getByRole('button', { name });
    const choose = (name) => fireEvent.click(button(name));
    const selected = () => screen.queryByRole('group', { name: /^Selected/ })?.getAttribute('aria-label');
    const weight = () => within(screen.getByRole('group', { name: 'Weights' })).getByRole('slider', { name: /^Room/ });

    test('sit in the tools, with nothing to undo or redo at first', () => {
      render(<App />);
      expect(button('Undo').parentElement).toBe(button('Room').parentElement);
      expect([button('Undo').disabled, button('Redo').disabled]).toEqual([true, true]);
    });

    test('undoes each edit in turn, Clear among them, and redoes them', () => {
      render(<App />);
      placeSensor(drawSquareRoom());
      choose('Clear');
      choose('Undo');
      expect(stored().sensors).toHaveLength(1);
      choose('Undo');
      expect(stored().sensors).toEqual([]);
      expect(stored().room).not.toBeNull();
      choose('Redo');
      expect(stored().sensors).toHaveLength(1);
      choose('Redo');
      expect(stored().room).toBeNull();
      expect(button('Redo').disabled).toBe(true);
    });

    test('an edit after an undo leaves nothing to redo', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Undo');
      expect(button('Redo').disabled).toBe(false);
      placeSensor(canvas);
      expect(button('Redo').disabled).toBe(true);
    });

    test('an edit that changes nothing leaves nothing to undo', () => {
      render(<App />);
      choose('Clear');
      expect(button('Undo').disabled).toBe(true);
    });

    test('a slider dragged is undone in one step', () => {
      render(<App />);
      drawSquareRoom();
      fireEvent.pointerDown(weight());
      ['0.5', '0.7', '0.9'].forEach((value) => fireEvent.change(weight(), { target: { value } }));
      fireEvent.pointerDown(weight());
      fireEvent.change(weight(), { target: { value: '1' } });
      choose('Undo');
      expect(stored().weights.room).toBe(0.9);
      choose('Undo');
      expect(stored().weights.room).toBe(0.3);
      expect(stored().room).not.toBeNull();
    });

    test('with Cmd or Ctrl+Z, and Shift to redo', () => {
      render(<App />);
      drawSquareRoom();
      fireEvent.keyDown(window, { key: 'z', metaKey: true });
      expect(stored().room).toBeNull();
      fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true });
      expect(stored().room).not.toBeNull();
    });

    test('lets go of a selection the undo removes', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      click(canvas, 3, 1);
      expect(selected()).toBe('Selected: Sensor 1');
      choose('Undo');
      expect(selected()).toBeUndefined();
    });

    test('lets go of any selection, so it never lands on what takes its place', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      choose('Select');
      click(canvas, 3, 1);
      choose('Undo');
      choose('Redo');
      expect(selected()).toBeUndefined();
      click(canvas, 3, 1);
      fireEvent.keyDown(window, { key: 'z', metaKey: true });
      fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true });
      expect(selected()).toBeUndefined();
    });

    test('back to drawing a room once closing it is undone', () => {
      render(<App />);
      drawSquareRoom();
      choose('Undo');
      expect(stored().draft).toHaveLength(4);
      expect(button('Room').getAttribute('aria-pressed')).toBe('true');
    });
  });

  describe('the plan is kept between visits', () => {
    test('as it was left', () => {
      render(<App />);
      placeSensor(drawSquareRoom());
      const left = total();
      cleanup();
      render(<App />);
      expect(total()).toBe(left);
      fireEvent.click(screen.getByRole('button', { name: 'Select' }));
      click(screen.getByLabelText('Room plan'), 3, 1);
      expect(screen.getByRole('group', { name: 'Selected: Sensor 1' })).toBeTruthy();
    });

    test('unless what was stored is no longer a plan', () => {
      render(<App />);
      drawSquareRoom();
      localStorage.setItem('room-sensors_plan', JSON.stringify({ room: 'square' }));
      cleanup();
      render(<App />);
      expect(screen.getByText('Close a room to score it.')).toBeTruthy();
    });
  });

  describe('saving plans', () => {
    const button = (name) => screen.getByRole('button', { name });
    const cards = () => screen.queryAllByRole('button', { name: /^Load / });
    const storedSaves = () => JSON.parse(localStorage.getItem('room-sensors_saved'));

    test('none at first, and nothing to save until there is a room', () => {
      render(<App />);
      expect(screen.getByText('No saved plans yet')).toBeTruthy();
      expect(button('Save').disabled).toBe(true);
    });

    test('saves the plan with a picture of it, newest last', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      fireEvent.click(button('Save'));
      placeSensor(canvas);
      fireEvent.click(button('Save'));
      expect(screen.queryByText('No saved plans yet')).toBeNull();
      expect(cards().map((card) => card.querySelector('img').getAttribute('src'))).toEqual(['data:image/png;base64,1', 'data:image/png;base64,2']);
      expect(storedSaves().map((saved) => saved.plan.sensors.length)).toEqual([0, 1]);
    });

    test('loads a saved plan in place of the plan, undone in one step', () => {
      render(<App />);
      drawSquareRoom();
      fireEvent.click(button('Save'));
      fireEvent.click(button('Clear'));
      fireEvent.click(button('Load Room 1'));
      expect(stored().room).not.toBeNull();
      expect(total()).toBe('0%');
      fireEvent.click(button('Undo'));
      expect(stored().room).toBeNull();
      expect(cards()).toHaveLength(1);
    });

    test('lets go of what was selected on loading a saved plan, as it may have its own item in that place', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      placeSensor(canvas);
      fireEvent.click(button('Sensor'));
      fireEvent.pointerDown(canvas, at(1, 3));
      fireEvent.pointerMove(canvas, at(3, 3));
      fireEvent.pointerUp(canvas, at(3, 3));
      fireEvent.click(button('Save'));
      fireEvent.click(button('Select'));
      click(canvas, 1, 3);
      expect(screen.getByRole('group', { name: 'Selected: Sensor 2' })).toBeTruthy();
      fireEvent.click(button('Load Room 1'));
      expect(screen.queryByRole('group', { name: /^Selected/ })).toBeNull();
    });

    test('pictures the plan itself, not the canvas with the handles of what is selected', () => {
      const copied = [];
      HTMLCanvasElement.prototype.getContext.mockReturnValue(
        new Proxy(fakeContext, { get: (context, key) => (key === 'drawImage' ? (source) => copied.push(source) : context[key]) }),
      );
      render(<App />);
      const canvas = drawSquareRoom();
      fireEvent.click(button('Select'));
      click(canvas, 5, 3);
      fireEvent.click(button('Save'));
      expect(copied).toHaveLength(1);
      expect(copied[0]).not.toBe(canvas);
    });

    test('deletes a saved plan, leaving the plan and the other saves', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      fireEvent.click(button('Save'));
      placeSensor(canvas);
      fireEvent.click(button('Save'));
      fireEvent.click(button('Delete Room 1'));
      expect(storedSaves().map((saved) => saved.plan.sensors.length)).toEqual([1]);
      expect(stored().sensors).toHaveLength(1);
      expect(button('Undo').disabled).toBe(false);
      fireEvent.click(button('Undo'));
      expect(cards()).toHaveLength(1);
    });

    test('are named after the next unused room number, each card loading by its name', () => {
      render(<App />);
      const canvas = drawSquareRoom();
      fireEvent.click(button('Save'));
      placeSensor(canvas);
      fireEvent.click(button('Save'));
      expect(cards().map((card) => card.getAttribute('aria-label'))).toEqual(['Load Room 1', 'Load Room 2']);
      fireEvent.click(button('Delete Room 1'));
      fireEvent.click(button('Save'));
      expect(storedSaves().map((saved) => saved.name)).toEqual(['Room 2', 'Room 1']);
    });

    describe('renaming a saved plan', () => {
      const nameField = (name) => screen.getByRole('textbox', { name: `Name of ${name}` });
      const saveOne = () => {
        render(<App />);
        drawSquareRoom();
        fireEvent.click(button('Save'));
      };

      test('takes the name typed in place under its card', () => {
        saveOne();
        const field = nameField('Room 1');
        act(() => field.focus());
        fireEvent.change(field, { target: { value: 'Lounge' } });
        fireEvent.keyDown(field, { key: 'Enter' });
        expect(document.activeElement).not.toBe(field);
        expect(button('Load Lounge')).toBeTruthy();
        expect(nameField('Lounge').value).toBe('Lounge');
        expect(storedSaves().map((saved) => saved.name)).toEqual(['Lounge']);
      });

      test('is not an edit to the plan, so Undo steps back through the plan and leaves the name', () => {
        saveOne();
        const field = nameField('Room 1');
        fireEvent.change(field, { target: { value: 'Lounge' } });
        fireEvent.blur(field);
        fireEvent.click(button('Undo'));
        expect(stored().room).toBeNull();
        expect(storedSaves().map((saved) => saved.name)).toEqual(['Lounge']);
      });

      test.each([
        ['Escape is pressed', (field) => fireEvent.keyDown(field, { key: 'Escape' })],
        ['the name is left blank', (field) => fireEvent.change(field, { target: { value: '  ' } })],
      ])('keeps its name where %s', (_, abandon) => {
        saveOne();
        const field = nameField('Room 1');
        act(() => field.focus());
        fireEvent.change(field, { target: { value: 'Lounge' } });
        abandon(field);
        act(() => field.blur());
        expect(nameField('Room 1').value).toBe('Room 1');
        expect(storedSaves().map((saved) => saved.name)).toEqual(['Room 1']);
      });
    });

    test('saved before they had names still load, named after the next unused room number', () => {
      render(<App />);
      drawSquareRoom();
      fireEvent.click(button('Save'));
      const [{ name, ...unnamed }] = storedSaves();
      localStorage.setItem('room-sensors_saved', JSON.stringify([unnamed]));
      cleanup();
      render(<App />);
      fireEvent.click(button('Clear'));
      fireEvent.click(button('Load Room 1'));
      expect(stored().room).toEqual(unnamed.plan.room);
    });

    test('are kept between visits, dropping any that no longer parse', () => {
      render(<App />);
      drawSquareRoom();
      fireEvent.click(button('Save'));
      const [kept] = storedSaves();
      localStorage.setItem('room-sensors_saved', JSON.stringify([{ ...kept, id: 'broken', plan: { room: 'square' } }, kept]));
      cleanup();
      render(<App />);
      expect(cards()).toHaveLength(1);
      fireEvent.click(button('Load Room 1'));
      expect(stored().room).toEqual(kept.plan.room);
    });
  });
});
