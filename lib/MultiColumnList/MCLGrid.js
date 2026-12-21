import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import classnames from 'classnames';
import { useIntl } from 'react-intl';
import { debounce, isEqual, isNil, noop, uniqueId } from 'lodash';
import css from './MCLGrid.css';
import { MCLPagingTypes } from '../..';
import SRStatus from '../SRStatus';
import Icon from '../Icon';
import EmptyMessage from '../EmptyMessage';
import { dataChangedOrLess, initColumnsFromData, CHANGE_DIFFERENCE, CHANGE_LESSDATA } from './MCLRenderer';
import { HotKeys } from '../HotKeys';
import { getNextFocusable } from '../../util/getFocusableElements';
import PrevNextPaginationRow from './PrevNextPaginationRow';
import gridRowFormatter from './gridRowFormatter';
import MCLGridRow, { getGridCellClass } from './MCLGridRow';
import { calculateColumnWidth3q } from './calculateWidth';

/* This component is a functional rewrite of MCL, focusing on a
 * CSS replacement for column-sizing logic.
 */

function isPercentage(value) {
  return typeof value === 'string' && value.trim().endsWith('%');
}

// A percentage in a max-content-wide table is circular and inflates the track; cqw resolves against the
// scroll wrapper (a size container) instead. Equivalent to the legacy share of the container's width.
function toContainerUnits(percentage) {
  return `${percentage.trim().slice(0, -1)}cqw`;
}

function toTrackSize(value) {
  if (typeof value === 'number') return `${value}px`;
  if (isPercentage(value)) return toContainerUnits(value);
  return value;
}

function isHint(width) {
  return typeof width === 'object' && width !== null;
}

// a scalar, non-percentage width is the column's exact size, so there is nothing to measure for it
function isFixedWidth(width) {
  return width !== undefined && !isHint(width) && !isPercentage(width);
}

/* Columns without an author-given maximum are capped at an equal share of the visible width, so one long
 * value can't claim much more than its fair portion: the more columns, the narrower the cap. It is CSS
 * (cqw), so it follows the container as it resizes; it never drops below MIN_AUTO_COLUMN_CAP, and a
 * column's min-content (e.g. its header) still wins over it.
 */
export const MIN_AUTO_COLUMN_CAP = 120;

export function getAutoColumnCap(columnCount) {
  return `max(${MIN_AUTO_COLUMN_CAP}px, 100cqw / ${Math.max(columnCount, 1)})`;
}

function getMinSide(width) {
  if (width === undefined) return 'min-content';
  if (typeof width === 'object' && width !== null) {
    return width.min !== undefined ? toTrackSize(width.min) : 'min-content';
  }
  // A percentage is a share of the available width rather than a size the column must keep, so
  // it may give way down to what its content needs instead of forcing the grid wider.
  if (isPercentage(width)) return 'min-content';
  return toTrackSize(width);
}

/* Measures unsized and hinted columns (and the last column) with the same third-quartile heuristic as the legacy
 * renderer (calculateColumnWidth3q). It reads the natural width of the header and of the first rows' cells,
 * so it must run against the unmeasured template, where each track is either max-content or its author
 * limit (content wraps at the limit, so a limited column never measures wider than it may be).
 * Cell padding is part of what is measured, so no extra width is added.
 */
const MEASURE_SAMPLE_SIZE = 50;

function getNaturalWidth(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const { paddingLeft, paddingRight } = window.getComputedStyle(el);
  return range.getBoundingClientRect().width + Number.parseFloat(paddingLeft) + Number.parseFloat(paddingRight);
}

export function measureAutoColumns(tableEl, columns, columnWidths = {}) {
  const measured = {};
  columns.forEach((col, index) => {
    // a plain width (fixed or percentage) is already exact; the last column is measured even then,
    // for its stretch floor
    const width = columnWidths[col];
    if (width !== undefined && !isHint(width) && index !== columns.length - 1) return;
    const selector = `[data-col-index="${index}"]`;
    const header = tableEl.querySelector(`[role="columnheader"]${selector}`);
    const cells = Array.from(tableEl.querySelectorAll(`[role="cell"]${selector}`)).slice(0, MEASURE_SAMPLE_SIZE);
    if (!header || !cells.length) return;
    // the header's inner wrapper is width: 100%, so sum its children instead of measuring the wrapper
    const inner = header.querySelector('[data-header-inner]');
    const { paddingLeft, paddingRight } = window.getComputedStyle(header);
    const headerWidth = inner
      ? Array.from(inner.children).reduce((sum, el) => sum + el.getBoundingClientRect().width, 0)
        + Number.parseFloat(paddingLeft) + Number.parseFloat(paddingRight)
      : getNaturalWidth(header);
    measured[col] = Math.ceil(calculateColumnWidth3q(
      { cache: cells.map(getNaturalWidth) },
      { request: () => headerWidth },
      col,
      0,
    ));
  });
  return measured;
}

// the smaller of the measured width and a limit; with nothing measured yet, the limit alone
function limitTo(measured, limit) {
  return measured === undefined ? limit : `min(${measured}, ${limit})`;
}

// an author-given floor for the last column: a fixed width or a hint's min (percentages don't set one)
function getAuthorMin(width) {
  if (isFixedWidth(width)) return toTrackSize(width);
  if (isHint(width) && width.min !== undefined) return toTrackSize(width.min);
  return undefined;
}

// The last column stretches (1fr) to fill any remaining container width unless its columnWidths entry
// explicitly defines a `max`, as in MCLRenderer.js's renderCells. That holds for omitted columns, scalar
// widths and {min}-only hints alike. Once measured, its floor is the measured (capped) width rather than
// its content: with its cells contained (.gridTableMeasured), the widest value can no longer stretch `1fr`
// and the whole table.
function getStretchingTrack(width, measured, cap) {
  if (measured === undefined) return `minmax(${getMinSide(width)}, 1fr)`;
  const floor = limitTo(measured, cap);
  const authorMin = getAuthorMin(width);
  const lowerBound = authorMin ? `max(${authorMin}, ${floor})` : floor;
  return `minmax(${lowerBound}, 1fr)`;
}

// A {min}, {max} or {min, max} hint. A hint without a max has no author limit, so it takes the same cap
// as an unsized column.
function getHintTrack(width, measured, cap) {
  const hasMax = width.max !== undefined;
  if (!hasMax && measured === undefined) return `minmax(${getMinSide(width)}, max-content)`;
  const limit = hasMax ? toTrackSize(width.max) : cap;
  return `minmax(${getMinSide(width)}, ${limitTo(measured, limit)})`;
}

function getUnsizedTrack(measured, cap) {
  const upperBound = measured === undefined ? 'max-content' : limitTo(measured, cap);
  return `minmax(min-content, ${upperBound})`;
}

// Plain percentage: exactly its share of the visible width (not shrunk to content; use a {min, max} hint
// for that), but never narrower than its content (e.g. the header).
function getPercentageTrack(width) {
  return `minmax(min-content, ${toContainerUnits(width)})`;
}

function getTrackSize(width, { isLast, measured, cap }) {
  const hasMax = isHint(width) && width.max !== undefined;
  if (isLast && !hasMax) return getStretchingTrack(width, measured, cap);
  if (width === undefined) return getUnsizedTrack(measured, cap);
  if (isHint(width)) return getHintTrack(width, measured, cap);
  if (isPercentage(width)) return getPercentageTrack(width);
  return toTrackSize(width);
}

/* Every track is bounded so that one long value can't widen its column, and short content doesn't fill
 * a limit it doesn't need. Until measurement, a track is max-content or its author limit; once measured,
 * the third-quartile width tightens it, and longer values wrap. A column is never narrower than its
 * min-content, so the header still fits.
 */
export function buildGridTemplateColumns(columns, columnWidths = {}, measuredWidths = {}) {
  const cap = getAutoColumnCap(columns.length);
  const trackSizes = columns.map((col, index) => getTrackSize(columnWidths[col], {
    isLast: index === columns.length - 1,
    measured: measuredWidths[col] !== undefined ? `${measuredWidths[col]}px` : undefined,
    cap,
  }));

  // Row/header boxes only span to the last *explicit* track line (grid-column: 1 / -1),
  // so when the real last column is capped by a max (no track above stretches), any
  // leftover container width sits outside all defined tracks and row backgrounds stop
  // short of the container edge. This synthetic trailing track has no data column/cell
  // rendered into it - it exists purely so spanning row boxes reach the container edge,
  // without changing any real column's width.
  // It is only added when the last column is capped: otherwise the last column's own `1fr`
  // reaches the edge, and a second `1fr` track would just take half of the leftover space.
  const lastWidth = columnWidths[columns[columns.length - 1]];
  const lastIsCapped = isHint(lastWidth) && lastWidth.max !== undefined;
  if (lastIsCapped) trackSizes.push('minmax(0, 1fr)');
  return trackSizes.join(' ');
}

/* When every column but the last has an explicit width, the tracks can be sized from the container
 * (percentages, hints and fixed sizes all resolve without looking at the content), so the grid can be
 * exactly as wide as the container and only grows beyond it when the minimum widths don't fit.
 * Otherwise (a column sized by its content) the grid is as wide as that content needs.
 */
export function shouldFitContainer(columns, columnWidths = {}) {
  return columns.slice(0, -1).every((col) => columnWidths[col] !== undefined);
}

export function getCanGoNext({
  contentData,
  pagingCanGoNext,
  pagingCanGoNextLoading,
  pagingOffset,
  totalCount,
}) {
  if (pagingCanGoNextLoading) return false;
  if (!isNil(pagingCanGoNext)) return pagingCanGoNext;

  const lastItemMissing = !contentData[contentData.length - 1];
  if (!totalCount) return lastItemMissing;
  if (!isNil(pagingOffset)) return (pagingOffset + contentData.length) !== totalCount;
  return contentData.length !== totalCount || lastItemMissing;
}

export function getCanGoPrevious({
  contentData,
  pagingCanGoPrevious,
  pagingCanGoPreviousLoading,
  pagingOffset,
}) {
  if (pagingCanGoPreviousLoading) return false;
  if (!isNil(pagingCanGoPrevious)) return pagingCanGoPrevious;
  if (!isNil(pagingOffset)) return pagingOffset !== 0;
  return !contentData[0];
}

// contentData may be a sparse array when paging a slice at a time, so the first/last
// populated indices come from its keys rather than from its length.
function getDataIndices(contentData) {
  const keys = Object.keys(contentData);
  if (!keys.length) return { dataStartIndex: 0, dataEndIndex: 0, isSparse: false };
  return {
    dataStartIndex: Number.parseInt(keys[0], 10),
    dataEndIndex: Number.parseInt(keys[keys.length - 1], 10),
    isSparse: keys.length !== contentData.length,
  };
}

const MCLGrid = ({
  autosize,
  columnIdPrefix,
  columnMapping = {},
  columnOverflow,
  columnWidths = {},
  containerRef,
  contentData,
  dndProvided,
  formatter,
  getCellClass: getBodyCellClass,
  getHeaderCellClass,
  getRowContainerClass,
  headerMetadata,
  headerRowClass,
  hidePageIndices,
  hotKeys,
  id,
  interactive = true,
  isEmptyMessage,
  isSelected = ({ item, criteria }) => isEqual(item, criteria),
  loading: loadingProp,
  maxHeight,
  nonInteractiveHeaders = [],
  onHeaderClick,
  onNeedMoreData,
  onScroll = noop,
  pageAmount = 30,
  pagingCanGoNext,
  pagingCanGoNextLoading,
  pagingCanGoPrevious,
  pagingCanGoPreviousLoading,
  pagingOffset,
  pagingType,
  dataEndReached = false,
  pureRows = false,
  rowFormatter = gridRowFormatter,
  rowMetadata,
  rowProps,
  rowUpdater = noop,
  scrollToIndex = 0,
  selectedClass,
  selectedRow,
  showSortIndicator = false,
  sortableFields = [],
  sortDirection,
  sortedColumn,
  sortOrder,
  stickyFirstColumn,
  stickyLastColumn,
  striped = true,
  totalCount,
  visibleColumns: visibleColumnsProp,
}) => {
  const { formatMessage } = useIntl();

  // Like the legacy MCL, without visibleColumns the columns come from the first item's keys, leaving out
  // anything listed in headerMetadata or rowMetadata. The key string keeps the array stable between renders.
  const derivedKeys = visibleColumnsProp ? '' : Object.keys(contentData[0] || {}).join('|');
  const visibleColumns = useMemo(
    // the legacy helper reads headerMetadata as a list of keys, so anything else is ignored here
    () => visibleColumnsProp || initColumnsFromData(
      contentData[0] || {},
      Array.isArray(headerMetadata) ? headerMetadata : undefined,
      rowMetadata,
    ),
    [visibleColumnsProp, derivedKeys, headerMetadata, rowMetadata] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const tableRef = useRef(null);
  const shortcutsRef = useRef(null);
  // the grid element is also handed to containerRef (a function or an object ref), as in the legacy MCL
  const setTableRef = useCallback((el) => {
    tableRef.current = el;
    if (typeof containerRef === 'function') containerRef(el);
    else if (containerRef) containerRef.current = el;
  }, [containerRef]);

  /* Columns are measured once per column configuration and result set, after the first render with data.
   * A new result set (re-sorted, re-searched, shrunk; not an appended page) bumps the generation, so the
   * next render uses the unmeasured template and measures again; widths from the previous results, which
   * may have held a long outlier, never carry over. Both steps run in layout effects, before paint.
   */
  const [dataGeneration, setDataGeneration] = useState(0);
  const prevMeasuredData = useRef(contentData);
  useLayoutEffect(() => {
    const { changed, changeType } = dataChangedOrLess(prevMeasuredData.current, contentData);
    prevMeasuredData.current = contentData;
    if (changed && (changeType === CHANGE_DIFFERENCE || changeType === CHANGE_LESSDATA)) {
      setDataGeneration(g => g + 1);
    }
  }, [contentData]);

  const measureKey = `${visibleColumns.join('|')}#${JSON.stringify(columnWidths)}#${dataGeneration}`;
  const [measurement, setMeasurement] = useState({ key: null, widths: {} });
  const measuredWidths = measurement.key === measureKey ? measurement.widths : {};
  const hasData = contentData.length > 0;
  useLayoutEffect(() => {
    if (!hasData || !tableRef.current || measurement.key === measureKey) return;
    setMeasurement({ key: measureKey, widths: measureAutoColumns(tableRef.current, visibleColumns, columnWidths) });
  }, [hasData, measureKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const template = buildGridTemplateColumns(visibleColumns, columnWidths, measuredWidths);
  const fitContainer = shouldFitContainer(visibleColumns, columnWidths);
  const lastColumnMeasured = measuredWidths[visibleColumns[visibleColumns.length - 1]] !== undefined;

  const keyId = useRef(uniqueId('mcl')).current;
  const statusRef = useRef(null);
  const scrollRef = useRef(null);
  const focusTargetIndex = useRef(null);
  const prevDataLength = useRef(contentData.length);
  const [loading, setLoading] = useState(false);

  const { dataStartIndex, dataEndIndex, isSparse } = getDataIndices(contentData);
  const firstIndex = dataStartIndex;

  const sendMessage = useCallback((message) => {
    statusRef.current?.sendMessage(message);
  }, []);

  const setFocusIndex = useCallback((index) => {
    focusTargetIndex.current = index;
  }, []);

  // Keep the latest props reachable from the debounced loader without recreating it.
  const loadMoreArgs = useRef({});
  loadMoreArgs.current = { loading, onNeedMoreData, firstIndex };

  const loadMore = useCallback((askAmount, index, direction) => {
    const { loading: isLoading, onNeedMoreData: needMore, firstIndex: first } = loadMoreArgs.current;
    if (!isLoading && needMore) {
      needMore(askAmount, index, first, direction);
      setLoading(true);
    }
  }, []);

  const debouncedLoadMore = useMemo(
    () => debounce(loadMore, 200, { trailing: true, leading: true }),
    [loadMore],
  );

  useEffect(() => () => debouncedLoadMore.cancel(), [debouncedLoadMore]);

  const handleLoadMore = useCallback((askAmount, index, direction) => {
    if (index === 0 || index === firstIndex || index % pageAmount !== 0) {
      debouncedLoadMore(askAmount, index, direction);
    } else {
      loadMore(askAmount, index, direction);
    }
  }, [debouncedLoadMore, firstIndex, loadMore, pageAmount]);

  // New data arrived: stop loading, announce growth, and restore focus after a page change.
  useEffect(() => {
    setLoading(false);
    if (prevDataLength.current && contentData.length > prevDataLength.current) {
      sendMessage(formatMessage({ id: 'stripes-components.mcl.additionalResultsLoaded' }));
    }
    prevDataLength.current = contentData.length;

    if (!isNil(focusTargetIndex.current)) {
      // empty slots only exist once sparse data has loaded; otherwise focus starts at the first row
      const targetIndex = isSparse ? focusTargetIndex.current : 0;
      const target = scrollRef.current?.querySelector(`[data-row-index="row-${targetIndex}"]`);
      if (target) {
        (getNextFocusable(target, true, true) || target).focus();
        focusTargetIndex.current = null;
      }
    }
  }, [contentData]); // eslint-disable-line react-hooks/exhaustive-deps

  // scrollToIndex: bring that row to the top of the visible rows (just under the sticky header) whenever it
  // changes, or once the row exists (e.g. after its page has loaded). 0, the default, leaves scrolling alone.
  useEffect(() => {
    const wrapper = scrollRef.current;
    const row = scrollToIndex > 0 ? wrapper?.querySelector(`[data-row-index="row-${scrollToIndex}"]`) : null;
    if (!wrapper || !row) return;
    const headerHeight = wrapper.querySelector('[role="row"]')?.getBoundingClientRect().height ?? 0;
    wrapper.scrollTop += row.getBoundingClientRect().top - wrapper.getBoundingClientRect().top - headerHeight;
  }, [scrollToIndex, contentData]);

  // Re-sorted or shrunken data starts over at the top; appended pages keep their scroll position.
  const prevContentData = useRef(contentData);
  useEffect(() => {
    const { changed, changeType } = dataChangedOrLess(prevContentData.current, contentData);
    if (changed && (changeType === CHANGE_DIFFERENCE || changeType === CHANGE_LESSDATA) && scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    prevContentData.current = contentData;
  }, [contentData]);

  const handleHeaderClick = (e, name) => {
    const meta = { name, alias: columnMapping[name] || name };
    headerMetadata?.[name]?.forEach?.((prop) => {
      meta[prop] = headerMetadata[name][prop];
    });
    onHeaderClick(e, meta);
  };

  const pagingState = {
    contentData,
    pagingCanGoNext,
    pagingCanGoNextLoading,
    pagingCanGoPrevious,
    pagingCanGoPreviousLoading,
    pagingOffset,
    totalCount,
  };
  const hasOffset = typeof pagingOffset !== 'undefined';

  const getCellClass = (colIndex) => getGridCellClass(colIndex, visibleColumns.length, stickyFirstColumn, stickyLastColumn);

  const isRowSelected = (item, rowIndex) => isSelected({ item, rowIndex, criteria: selectedRow });

  const renderHeader = (col, i) => {
    const slug = col === ' ' ? i : col.replace(/\s/g, '').toLowerCase();
    const idPrefix = columnIdPrefix ? `${columnIdPrefix}-` : '';
    const isSorted = sortOrder === col || sortedColumn === col;
    const isInteractive = !!onHeaderClick && !nonInteractiveHeaders.includes(col);
    const isSortable = sortableFields.length ? sortableFields.includes(col) : isInteractive;
    const customClass = typeof getHeaderCellClass === 'function' ? getHeaderCellClass(col) : undefined;
    const label = columnMapping[col] || col;

    const content = (
      <div className={css.gridHeaderInner} data-header-inner>
        <span className={css.gridHeaderContent}>{label}</span>
        <span
          className={classnames(css.gridSortIndicatorSpace, {
            [css.gridAscending]: isSorted && sortDirection === 'ascending',
            [css.gridDescending]: isSorted && sortDirection === 'descending',
            [css.gridSortable]: showSortIndicator && isSortable && !isSorted,
          })}
          aria-hidden="true"
        />
      </div>
    );

    return (
      <div
        key={col}
        id={`${idPrefix}list-column-${slug}`}
        className={classnames(getCellClass(i), customClass, {
          [css.gridHeaderClickable]: isInteractive,
          [css.gridHeaderSorted]: isSorted,
        })}
        role="columnheader"
        aria-colindex={i + 1}
        data-col-index={i}
        aria-sort={isSorted ? sortDirection : 'none'}
      >
        {isInteractive ? (
          <div
            role="button"
            tabIndex="0"
            className={css.gridHeaderButton}
            data-test-clickable-header
            id={`${idPrefix}clickable-list-column-${slug}`}
            onClick={(e) => handleHeaderClick(e, col)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleHeaderClick(e, col); }}
            onKeyUp={(e) => { if (e.key === ' ') handleHeaderClick(e, col); }}
          >
            {content}
          </div>
        ) : content}
      </div>
    );
  };

  // like the legacy MCL, getRowContainerClass receives the default class and returns the class to use
  const defaultTableClass = classnames(css.gridTable, {
    [css.gridTableFit]: fitContainer,
    [css.gridTableMeasured]: lastColumnMeasured,
    [css.gridTableUnstriped]: !striped,
  });
  const tableClass = typeof getRowContainerClass === 'function'
    ? getRowContainerClass(defaultTableClass)
    : defaultTableClass;

  if (contentData.length === 0 && !loadingProp) {
    return (
      <div className={css.gridEmptyMessage} id={id ? `${id}-empty` : undefined}>
        {typeof isEmptyMessage === 'string' ? <EmptyMessage>{isEmptyMessage}</EmptyMessage> : isEmptyMessage}
      </div>
    );
  }

  const grid = (
    <div
      ref={shortcutsRef}
      className={classnames(css.gridContainer, { [css.gridContainerAutosize]: autosize })}
      style={maxHeight ? { maxHeight } : undefined}
    >
      <SRStatus ref={statusRef} />
      <div
        className={css.gridScrollWrapper}
        ref={scrollRef}
        // same arguments as the legacy MCL: the event, then the scroll offsets
        onScroll={(e) => onScroll(e, e.currentTarget.scrollTop, e.currentTarget.scrollLeft)}
      >
        <div
          className={tableClass}
          id={id}
          ref={setTableRef}
          role="grid"
          aria-colcount={visibleColumns.length}
          aria-rowcount={(totalCount || contentData.length) + 1}
          style={{ '--col-template': template }}
        >
          <div className={classnames(css.gridHeaderRow, headerRowClass)} role="row" aria-rowindex={1}>
            {visibleColumns.map(renderHeader)}
          </div>
          {contentData.map((row, rowIndex) => (
            <MCLGridRow
              // eslint-disable-next-line react/no-array-index-key
              key={rowIndex}
              columnMapping={columnMapping}
              columnOverflow={columnOverflow}
              formatter={formatter}
              getCellClass={getBodyCellClass}
              interactive={interactive}
              pureRows={pureRows}
              rowData={row}
              rowFormatter={rowFormatter}
              rowIndex={rowIndex}
              rowOffset={hasOffset ? pagingOffset : 0}
              rowProps={rowProps}
              rowUpdateKey={rowUpdater(row, rowIndex)}
              selected={!!isRowSelected(row, rowIndex)}
              selectedClass={selectedClass}
              stickyFirstColumn={stickyFirstColumn}
              stickyLastColumn={stickyLastColumn}
              visibleColumns={visibleColumns}
            />
          ))}
          {dndProvided?.placeholder && (
            // keeps the space of a row that is being dragged; it spans the whole grid rather than one track
            <div className={css.gridDndPlaceholder}>{dndProvided.placeholder}</div>
          )}
        </div>
      </div>
      {loadingProp && (
        <div className={css.gridContentLoadingRow}>
          <div className={css.gridContentLoading}>
            <Icon icon="spinner-ellipsis" width="35px" />
          </div>
        </div>
      )}
      {pagingType === MCLPagingTypes.PREV_NEXT && (
        <div className={css.gridPaging}>
          <PrevNextPaginationRow
            activeNext={getCanGoNext(pagingState)}
            activePrevious={getCanGoPrevious(pagingState)}
            dataEndReached={dataEndReached}
            handleLoadMore={handleLoadMore}
            id={id}
            keyId={keyId}
            loading={loading}
            loadingNext={pagingCanGoNextLoading}
            loadingPrevious={pagingCanGoPreviousLoading}
            pageAmount={pageAmount}
            pagingOffset={pagingOffset}
            rowIndex={dataEndIndex}
            sendMessage={sendMessage}
            dataStartIndex={(hasOffset ? pagingOffset : dataStartIndex) + 1}
            dataEndIndex={(hasOffset ? pagingOffset + dataEndIndex : dataEndIndex) + 1}
            hidePageIndices={hidePageIndices}
            setFocusIndex={setFocusIndex}
          />
        </div>
      )}
    </div>
  );

  // Like the legacy MCL, hotKeys.handlers run while focus is inside the grid. Their key combinations come
  // from the app's key map (context) and from hotKeys.keyMap. Without hotKeys the grid isn't wrapped at all.
  if (!hotKeys) return grid;
  return (
    <HotKeys keyMap={hotKeys.keyMap} handlers={hotKeys.handlers || {}} attach={shortcutsRef} noWrapper>
      {grid}
    </HotKeys>
  );
};

MCLGrid.propTypes = {
  autosize: PropTypes.bool,
  columnIdPrefix: PropTypes.string,
  formatter: PropTypes.object,
  getCellClass: PropTypes.func,
  getHeaderCellClass: PropTypes.func,
  getRowContainerClass: PropTypes.func,
  headerMetadata: PropTypes.oneOfType([PropTypes.object, PropTypes.arrayOf(PropTypes.string)]),
  headerRowClass: PropTypes.string,
  isEmptyMessage: PropTypes.oneOfType([PropTypes.string, PropTypes.node]),
  loading: PropTypes.bool,
  interactive: PropTypes.bool,
  isSelected: PropTypes.func,
  nonInteractiveHeaders: PropTypes.arrayOf(PropTypes.string),
  onHeaderClick: PropTypes.func,
  pureRows: PropTypes.bool,
  rowFormatter: PropTypes.func,
  rowProps: PropTypes.object,
  rowUpdater: PropTypes.func,
  selectedClass: PropTypes.string,
  selectedRow: PropTypes.object,
  showSortIndicator: PropTypes.bool,
  sortableFields: PropTypes.arrayOf(PropTypes.string),
  sortDirection: PropTypes.oneOf(['ascending', 'descending']),
  sortedColumn: PropTypes.string,
  sortOrder: PropTypes.string,
  columnMapping: PropTypes.object,
  columnOverflow: PropTypes.object,
  containerRef: PropTypes.oneOfType([PropTypes.func, PropTypes.object]),
  dndProvided: PropTypes.shape({
    placeholder: PropTypes.node,
  }),
  hotKeys: PropTypes.shape({
    handlers: PropTypes.object,
    keyMap: PropTypes.object,
  }),
  onScroll: PropTypes.func,
  rowMetadata: PropTypes.arrayOf(PropTypes.string),
  scrollToIndex: PropTypes.number,
  visibleColumns: PropTypes.arrayOf(PropTypes.string),
  columnWidths: PropTypes.object,
  contentData: PropTypes.arrayOf(PropTypes.object).isRequired,
  maxHeight: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  stickyFirstColumn: PropTypes.bool,
  stickyLastColumn: PropTypes.bool,
  striped: PropTypes.bool,
  dataEndReached: PropTypes.bool,
  hidePageIndices: PropTypes.bool,
  id: PropTypes.string,
  onNeedMoreData: PropTypes.func,
  pageAmount: PropTypes.number,
  pagingCanGoNext: PropTypes.bool,
  pagingCanGoNextLoading: PropTypes.bool,
  pagingCanGoPrevious: PropTypes.bool,
  pagingCanGoPreviousLoading: PropTypes.bool,
  pagingOffset: PropTypes.number,
  pagingType: PropTypes.string,
  totalCount: PropTypes.number,
};

export default MCLGrid;
