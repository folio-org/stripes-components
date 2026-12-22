import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MultiColumnList from '../MultiColumnList';
import Checkbox from '../../Checkbox';
import Button from '../../Button';
import TextField from '../../TextField';

import { syncGenerate } from './service';

/**
 * A selectable list with a "select all" header and `pureRows` that can be switched on and off.
 * The data buttons show how changes to `contentData` interact with `pureRows`:
 *  - "Load more" appends items and keeps the existing item objects, so only the new rows render.
 *  - "Reload (new objects)" supplies equal content in new objects, so every row renders - the references changed.
 *  - "Edit row 3" replaces one item with a new object. When MCL notices the content change it re-measures and
 *    re-renders all rows; when it doesn't, only that row renders.
 *  - "Load new data" replaces everything, so all rows render.
 * The text field keeps its value in the parent's state, so every keystroke re-renders the parent (and MCL).
 * With `pureRows` off, that re-renders every row on each keystroke and typing becomes sluggish.
 * With `pureRows` on, no rows render and typing stays responsive.
 * The "Cell renders" counter shows how many times the row formatter ran for the latest interaction:
 *  - with `pureRows` off, every interaction runs it for every row.
 *  - with `pureRows` on, only rows whose checked state changed render. Toggling "Re-render parent" renders none.
 */
const INITIAL_COUNT = 1500;
const LOAD_MORE_COUNT = 50;

const PureRows = () => {
  const [data, setData] = useState(() => syncGenerate(INITIAL_COUNT, 0));
  const [pureRows, setPureRows] = useState(true);
  const [selected, setSelected] = useState({}); // { [item.index]: true }
  const [text, setText] = useState('');
  const [parentRenders, setParentRenders] = useState(0);
  const [lastRenderCount, setLastRenderCount] = useState(0);

  const renderCount = useRef(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  // After each interaction, publish how many rows rendered and start counting again.
  // renderCount is a ref bumped by rows during render, so it is only final once the commit
  // is done. Reading it mid-render would give a partial count, and resetting it is a side effect. The result is
  // copied into state so the demo can display it. The dependencies are the interactions that cause row renders.
  useEffect(() => {
    setLastRenderCount(renderCount.current);
    renderCount.current = 0;
  }, [selected, parentRenders, pureRows, data, text]);

  const loadMore = () => setData(prev => [
    ...prev,
    ...syncGenerate(prev.length + LOAD_MORE_COUNT, prev.length),
  ]);
  const reload = () => setData(prev => prev.map(item => ({ ...item })));
  const editRow = () => setData(prev => prev.map((item, i) => (
    i === 3 ? { ...item, title: `${item.title} (edited)` } : item
  )));
  const loadNew = () => {
    setSelected({});
    setData(syncGenerate(INITIAL_COUNT, 0));
  };

  const toggle = useCallback((e) => {
    const { value, checked } = e.target;
    setSelected(prev => ({ ...prev, [value]: checked }));
  }, []);

  // The formatter reads `selected` through a ref so that it can stay referentially stable.
  // A new formatter would make every row render, with or without `pureRows`.
  const formatter = useMemo(() => ({
    select: (item) => {
      renderCount.current++;
      return (
        <Checkbox
          aria-label={`Select ${item.index}`}
          value={item.index.toString()}
          checked={!!selectedRef.current[item.index]}
          onChange={toggle}
        />
      );
    },
  }), [toggle]);

  // `selected` is outside of `contentData`, so tell MCL when a row's output changes with a primitive
  // that differs only when this row's checked state does.
  const rowUpdater = useCallback((item) => (selected[item.index] ? 'checked' : 'unchecked'), [selected]);

  const allSelected = data.every(item => selected[item.index]);
  const toggleAll = (e) => {
    setSelected(e.target.checked ? Object.fromEntries(data.map(item => [item.index, true])) : {});
  };

  // header content isn't an input for rows, so it can change freely.
  const columnMapping = {
    select: <Checkbox aria-label="Select all" checked={allSelected} onChange={toggleAll} />,
  };

  const visibleColumns = useMemo(() => ['select', 'index', 'title', 'email'], []);

  return (
    <>
    <p>
      This example shows the use of the `pureRows` prop to optimize rendering performance in a view with a 1500 row MultiColumnList.
      Try typing in the text field below and observe the performance with and without 'pureRows' enabled.
      You can also use React DevTools to display when componets and rows are re-rendering.
    </p>
      <p>
        <Checkbox
          label="pureRows"
          checked={pureRows}
          onChange={(e) => setPureRows(e.target.checked)}
        />
        <TextField
          label="Parent state (type here)"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button onClick={() => setParentRenders(n => n + 1)}>
          Re-render parent
        </Button>
        <Button onClick={loadMore}>Load more</Button>
        <Button onClick={reload}>Reload (new objects)</Button>
        <Button onClick={editRow}>Edit row 3</Button>
        <Button onClick={loadNew}>Load new data</Button>
        {' '}
        <span data-testid="render-count">Cell renders for last interaction: {lastRenderCount}</span>
      </p>
      <div style={{ height: '300px', width: '600px' }}>
        <MultiColumnList
          useCSSGrid
          contentData={data}
          columnMapping={columnMapping}
          formatter={formatter}
          rowUpdater={rowUpdater}
          visibleColumns={visibleColumns}
          pureRows={pureRows}
        />
      </div>
    </>
  );
};

export default PureRows;
