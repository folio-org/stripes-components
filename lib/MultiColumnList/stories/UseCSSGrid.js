import React, { useCallback, useMemo, useState } from 'react';
import MultiColumnList from '../MultiColumnList';
import Checkbox from '../../Checkbox';
import TextField from '../../TextField';
import Select from '../../Select';
import InfoPopover from '../../InfoPopover';
import Button from '../../Button';
import TextLink from '../../TextLink';
import Headline from '../../Headline';
import { syncGenerate } from './service';

/* A single MCL with controls for exploring the `useCSSGrid` implementation:
 * column widths (single value or min/max), sticky columns, paging, row count, sorting
 * and reloading of the data. Prop/data toggles sit in the left column, column width
 * selects and the grid in the right column.
 */

const TOTAL_COUNT = 500;
const columns = ['selected', 'index', 'title', 'email', 'date'];
const columnMapping = {
  selected: 'Selected',
  index: 'Index',
  title: 'Title',
  email: 'Email',
  date: 'Date',
};
const sortableFields = ['index', 'title', 'email', 'name', 'phone', 'date'];

// Extra columns, added after the date column when a sticky column option is on, so that the grid
// overflows horizontally and the sticky column(s) stay in place while scrolling.
const extraColumns = ['name', 'phone'];
const extraColumnMapping = { name: 'Name', phone: 'Phone' };

// Width choices offered for every column. `width` is what gets passed in columnWidths.
const widthOptions = [
  { value: 'single:60px', label: '60px', width: '60px' },
  { value: 'single:100px', label: '100px', width: '100px' },
  { value: 'single:200px', label: '200px', width: '200px' },
  { value: 'single:10%', label: '10%', width: '10%' },
  { value: 'single:25%', label: '25%', width: '25%' },
  { value: 'single:40%', label: '40%', width: '40%' },
  { value: 'minmax:px-short', label: 'min 80px / max 150px', width: { min: '80px', max: '150px' } },
  { value: 'minmax:px-long', label: 'min 80px / max 400px', width: { min: '80px', max: '400px' } },
  { value: 'minmax:pct-short', label: 'min 10% / max 20%', width: { min: '10%', max: '20%' } },
  { value: 'minmax:pct-long', label: 'min 10% / max 50%', width: { min: '10%', max: '50%' } },
  { value: 'minmax:mixed-long', label: 'min 100px / max 60%', width: { min: '100px', max: '60%' } },
  { value: 'min:px-short', label: 'min 80px (no max)', width: { min: '80px' } },
  { value: 'min:px-long', label: 'min 200px (no max)', width: { min: '200px' } },
  { value: 'min:pct', label: 'min 15% (no max)', width: { min: '15%' } },
];
const widthByValue = Object.fromEntries(widthOptions.map(o => [o.value, o.width]));
const selectOptions = widthOptions.map(({ value, label }) => ({ value, label }));

const defaultWidthChoices = {
  selected: 'single:100px',
  index: 'single:100px',
  title: 'minmax:px-long',
  email: 'minmax:pct-short',
  date: 'single:200px',
  name: 'single:200px',
  phone: 'single:200px',
};

const compare = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return `${a}`.localeCompare(`${b}`);
};

const UseCSSGrid = () => {
  const [stickyFirstColumn, setStickyFirstColumn] = useState(false);
  const [stickyLastColumn, setStickyLastColumn] = useState(false);
  const [paged, setPaged] = useState(false);
  const [rowCount, setRowCount] = useState(20);
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState({ column: 'index', direction: 'ascending' });
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [loading, setLoading] = useState(false);
  const [allData, setAllData] = useState(() => syncGenerate(TOTAL_COUNT, 0));

  const [provideWidths, setProvideWidths] = useState(true);
  const [widthChoices, setWidthChoices] = useState(defaultWidthChoices);

  const hasSticky = stickyFirstColumn || stickyLastColumn;
  const visibleColumns = useMemo(() => (hasSticky ?
    [...columns, ...extraColumns] :
    columns), [hasSticky]);

  const columnWidths = useMemo(() => {
    if (!provideWidths) return undefined;
    const widths = visibleColumns.reduce((acc, column) => {
      acc[column] = widthByValue[widthChoices[column]];
      return acc;
    }, {});
    return widths;
  }, [provideWidths, widthChoices, visibleColumns]);

  const sortedData = useMemo(() => {
    const dir = sort.direction === 'ascending' ? 1 : -1;
    return [...allData].sort((a, b) => dir * compare(a[sort.column], b[sort.column]));
  }, [allData, sort]);

  const pageSize = Math.max(1, rowCount);
  const contentData = paged ?
    sortedData.slice(offset, offset + pageSize) :
    sortedData.slice(0, pageSize);

  const reload = useCallback(() => {
    setLoading(true);
    setTimeout(() => {
      setAllData(syncGenerate(TOTAL_COUNT, 0));
      setSelectedIds(new Set());
      setOffset(0);
      setLoading(false);
    }, 800);
  }, []);

  const onHeaderClick = (_e, { name }) => {
    setSort((cur) => ({
      column: name,
      direction: cur.column === name && cur.direction === 'ascending' ? 'descending' : 'ascending',
    }));
    setOffset(0);
  };

  const toggleSelected = (index) => setSelectedIds((cur) => {
    const next = new Set(cur);
    if (next.has(index)) next.delete(index); else next.add(index);
    return next;
  });

  const formatter = {
    selected: (item) => (
      <Checkbox
        aria-label={`Select row ${item.index}`}
        checked={selectedIds.has(item.index)}
        onChange={() => toggleSelected(item.index)}
      />
    ),
    title: (item) => <TextLink href={`#title-${item.index}`}>{item.title}</TextLink>,
    email: (item) => <TextLink href={`mailto:${item.email}`}>{item.email}</TextLink>,
  };

  return (
    <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'flex-start' }}>
      <div style={{ flex: '0 0 15rem' }}>
        <Headline>Grid properties</Headline>
        <Checkbox
          label="Sticky first column"
          checked={stickyFirstColumn}
          onChange={(e) => setStickyFirstColumn(e.target.checked)}
        />
        <Checkbox
          label="Sticky last column"
          checked={stickyLastColumn}
          onChange={(e) => setStickyLastColumn(e.target.checked)}
        />
        <Checkbox
          label="Paging (prev/next)"
          checked={paged}
          onChange={(e) => {
            setPaged(e.target.checked);
            setOffset(0);
          }}
        />
        <Checkbox
          label="Provide column widths"
          checked={provideWidths}
          onChange={(e) => setProvideWidths(e.target.checked)}
        />
        <TextField
          label={paged ? 'Rows per page' : 'Visible rows'}
          type="number"
          min={1}
          max={TOTAL_COUNT}
          value={rowCount}
          onChange={(e) => {
            setRowCount(Math.min(TOTAL_COUNT, Math.max(1, Number(e.target.value) || 1)));
            setOffset(0);
          }}
        />
        <Button onClick={reload} disabled={loading}>Reload data</Button>
      </div>

      <div style={{ flex: '1 1 auto', minWidth: 0 }}>
        {provideWidths ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', margin: '0.5rem 0' }}>
              <strong>Column width settings</strong>
              <InfoPopover
                content={(
                  <p style={{ margin: 0 }}>
                    A single pixel value (such as 100px) fixes the column&apos;s width. A <em>min / max</em> choice lets the
                    column size itself between the two values: it won&apos;t get narrower than the min or wider than the
                    max. The short and long max values show how far a column may stretch. A <em>min (no max)</em>{' '}
                    choice keeps the column at least that wide, and otherwise sizes it to its content, up to the
                    standard maximum (see its info popover) or the min, whichever is higher. A single percentage is treated as a maximum, so that
                    column may end up narrower than the percentage if there isn&apos;t enough content to fill it.
                  </p>
                )}
              />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {visibleColumns.map((column) => (
                <div key={column} style={{ flex: '1 1 9rem', minWidth: 0 }}>
                  <Select
                    label={{ ...columnMapping, ...extraColumnMapping }[column]}
                    dataOptions={selectOptions}
                    value={widthChoices[column]}
                    onChange={(e) => setWidthChoices((cur) => ({ ...cur, [column]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          </>
        ) : (
          <p style={{ marginTop: 0 }}>
            No column widths are set, so every column uses the standard maximum (see its info popover).
          </p>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', margin: '0.5rem 0' }}>
          <strong>Standard maximum widths may apply</strong>
          <InfoPopover
            content={(
              <p style={{ margin: 0 }}>
                A column with no width, or with only a minimum set for a width hint, is as wide as its content, up to a maximum that is an equal
                share of the grid&apos;s visible width (never less than 120px). With {visibleColumns.length} columns, each
                column can use up to 1/{visibleColumns.length} of the width. Longer values wrap onto more lines.
                A column is never narrower than its header, and the maximum adjusts as the grid is resized.
              </p>
            )}
          />
        </div>

        <div style={{ width: '100%', maxWidth: '800px', height: '420px' }}>
          <MultiColumnList
            useCSSGrid
            striped
            contentData={contentData}
            columnWidths={columnWidths}
            visibleColumns={visibleColumns}
            columnMapping={{ ...columnMapping, ...extraColumnMapping }}
            formatter={formatter}
            interactive={false}
            maxHeight={420}
            loading={loading}
            stickyFirstColumn={stickyFirstColumn}
            stickyLastColumn={stickyLastColumn}
            showSortIndicator
            sortableFields={sortableFields}
            sortedColumn={sort.column}
            sortDirection={sort.direction}
            onHeaderClick={onHeaderClick}
            {...(paged ? {
              pagingType: 'prev-next',
              pagingOffset: offset,
              pageAmount: pageSize,
              totalCount: TOTAL_COUNT,
              onNeedMoreData: (_amount, index) => setOffset(index),
            } : {})}
          />
        </div>
      </div>
    </div>
  );
};

export default UseCSSGrid;
