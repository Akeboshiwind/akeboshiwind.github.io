import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { App } from './app.jsx';

beforeEach(() => {
  localStorage.clear();
  // jsdom lays nothing out: 1px per minute over the example's 10:00–17:00.
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(420);
  HTMLElement.prototype.setPointerCapture = () => {};
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const button = (name) => screen.getByRole('button', { name });
const bar = (name) => screen.getByRole('slider', { name: `Move ${name}` });
const times = (name) => bar(name).getAttribute('aria-valuetext');
const loadExample = () => {
  render(<App />);
  fireEvent.click(button('Load an example dinner'));
};
const pointer = (type, target, clientX) => fireEvent(target, Object.assign(
  new MouseEvent(type, { bubbles: true, clientX, button: 0 }), { pointerId: 1 },
));

describe('Christmas Cooking Planner', () => {
  test('adds a dish of several steps, ready for dinner, and remembers it', () => {
    render(<App />);
    fireEvent.click(button('Add dish'));
    expect(button('Save').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Dish'), { target: { value: 'Potatoes' } });
    fireEvent.change(screen.getByLabelText('Step 1 minutes'), { target: { value: '10' } });
    fireEvent.click(button('Add step'));
    fireEvent.change(screen.getByLabelText('Step 2 minutes'), { target: { value: '60' } });
    fireEvent.click(button('Save'));
    expect(times('Potatoes')).toBe('13:50 to 15:00');

    cleanup();
    render(<App />);
    expect(times('Potatoes')).toBe('13:50 to 15:00');
  });

  test('dragging a bar moves the dish in five-minute steps and lowers the stack', () => {
    loadExample();
    expect(screen.getByText(/^Busiest: 6 at once/)).toBeTruthy();
    pointer('pointerdown', bar('Sprouts'), 300);
    pointer('pointermove', bar('Sprouts'), 239);
    pointer('pointerup', bar('Sprouts'), 239);
    expect(times('Sprouts')).toBe('13:50 to 14:00');
    expect(screen.getByText(/^Busiest: 5 at once/)).toBeTruthy();
    pointer('pointermove', bar('Sprouts'), 100);
    expect(times('Sprouts')).toBe('13:50 to 14:00');
  });

  test('a cancelled drag puts the dish back', () => {
    loadExample();
    pointer('pointerdown', bar('Sprouts'), 300);
    pointer('pointermove', bar('Sprouts'), 200);
    pointer('pointercancel', bar('Sprouts'), 200);
    expect(times('Sprouts')).toBe('14:50 to 15:00');
  });

  test('arrow keys move a focused bar', () => {
    loadExample();
    fireEvent.keyDown(bar('Sprouts'), { key: 'ArrowLeft' });
    expect(times('Sprouts')).toBe('14:45 to 14:55');
  });

  test('moving dinner moves everything with it', () => {
    loadExample();
    fireEvent.change(screen.getByLabelText('Dinner at'), { target: { value: '18:00' } });
    expect(times('Sprouts')).toBe('17:50 to 18:00');
  });

  test('a dish can be edited and deleted', () => {
    loadExample();
    fireEvent.click(button('Edit Sprouts'));
    fireEvent.change(screen.getByLabelText('Step 1 minutes'), { target: { value: '15' } });
    fireEvent.click(button('Save'));
    expect(times('Sprouts')).toBe('14:45 to 15:00');
    fireEvent.click(button('Edit Sprouts'));
    fireEvent.click(button('Delete'));
    expect(screen.queryByRole('slider', { name: 'Move Sprouts' })).toBeNull();
  });
});
