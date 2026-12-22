// Interactors for MCLGrid, built on the grid's own markup (role=grid / columnheader / row / cell and the
// grid* CSS-module classes) rather than the legacy mcl* markup.
// TODO: move to the stripes-testing repo.
import { Button, HTML, isVisible } from '@folio/stripes-testing';

const content = (el) => el.textContent;
const rowNumber = (el) => parseInt(el.getAttribute('data-row-index').replace('row-', ''), 10);

const gridEl = (el) => el.querySelector('[role=grid]');
const scrollWrapper = (el) => el.querySelector('[class*=gridScrollWrapper]');
const headerEls = (el) => [...el.querySelectorAll('[role=columnheader]')];
const headerTexts = (el) => headerEls(el).map(content);
const clickableHeader = (el) => el.querySelector('[data-test-clickable-header]');

export const GridEmpty = HTML.extend('MCL grid empty message')
  .selector('[class*=gridEmptyMessage]')
  .locator(content)
  .filters({ content });

export const GridHeader = HTML.extend('MCL grid header')
  .selector('[role=columnheader]')
  .locator(content)
  .filters({
    content,
    index: (el) => parseInt(el.getAttribute('data-col-index'), 10),
    id: (el) => el.getAttribute('id'),
    sort: (el) => el.getAttribute('aria-sort'),
    className: (el) => el.className,
    interactive: (el) => !!clickableHeader(el),
    buttonTag: (el) => clickableHeader(el)?.tagName,
    buttonType: (el) => clickableHeader(el)?.getAttribute('type'),
    buttonHasRole: (el) => clickableHeader(el)?.hasAttribute('role'),
    buttonHasTabindex: (el) => clickableHeader(el)?.hasAttribute('tabindex'),
  })
  .actions({
    // activates the header's sort button
    click: ({ perform }) => perform((el) => clickableHeader(el).click()),
    clickElement: ({ perform }) => perform((el) => el.click()),
  });

export const GridRow = HTML.extend('MCL grid row')
  .selector('[data-row-index]')
  .locator(content)
  .filters({
    content,
    index: rowNumber,
    // 1-based, counting the header row
    ariaRowIndex: (el) => +el.getAttribute('aria-rowindex'),
    role: (el) => el.getAttribute('role'),
    selected: (el) => el.getAttribute('aria-selected') === 'true',
    focusable: (el) => el.hasAttribute('tabindex'),
    focused: (el) => el.contains(el.ownerDocument.activeElement),
    cellCount: (el) => el.querySelectorAll('[role=cell]').length,
    checkboxCount: (el) => el.querySelectorAll('input[type=checkbox]').length,
    ariaLabel: (el) => el.getAttribute('aria-label'),
    innerHTML: (el) => el.innerHTML,
    innerText: (el) => el.innerText,
  });

export const GridCell = HTML.extend('MCL grid cell')
  .selector('[role=cell]')
  .locator(content)
  .filters({
    content,
    row: (el) => rowNumber(el.parentElement),
    columnIndex: (el) => parseInt(el.getAttribute('data-col-index'), 10),
    column: (el) => headerTexts(el.closest('[role=grid]'))[el.getAttribute('data-col-index')],
    columnId: (el) => headerEls(el.closest('[role=grid]'))[el.getAttribute('data-col-index')]?.id,
    selected: (el) => el.parentElement.getAttribute('aria-selected') === 'true',
    className: (el) => el.className,
    visible: (el) => isVisible(el),
    clickable: (el) => !!el.querySelector('a')?.href,
    inputTextFieldNames: (el) => [...el.querySelectorAll('input')].map((input) => input.name),
    liValues: (el) => [...el.querySelectorAll('li')].map((li) => li.textContent),
    innerHTML: (el) => el.innerHTML,
    innerText: (el) => el.innerText,
    boldText: (el) => el.querySelector('b')?.innerText,
    highlightedText: (el) => el.querySelector('mark')?.innerText,
  })
  .actions({ hrefClick: ({ perform }) => perform((el) => el.querySelector('a').click()) });

export const DndPlaceholder = HTML.extend('MCL grid dnd placeholder')
  .selector('[data-test-dnd-placeholder]')
  .filters({
    // The placeholder is empty outside of a drag, so it has no size. Redefining `visible` without the base
    // interactor's `default: true` lets it match on presence; pass `visible: true` to require visibility.
    visible: (el) => isVisible(el),
    parentClass: (el) => el.parentElement.className,
  });

export const Grid = HTML.extend('MCL grid')
  .selector('[class*=gridContainer]')
  .locator((el) => gridEl(el)?.id)
  .filters({
    id: (el) => gridEl(el).id,
    dataTestId: (el) => el.parentElement.getAttribute('data-testid'),
    role: (el) => gridEl(el).getAttribute('role'),
    tableClass: (el) => gridEl(el).className,
    colTemplate: (el) => gridEl(el).style.getPropertyValue('--col-template'),
    columns: headerTexts,
    columnCount: (el) => headerEls(el).length,
    rowCount: (el) => el.querySelectorAll('[data-row-index]').length,
    totalCount: (el) => Number(gridEl(el).dataset.totalCount || 0),
    ariaRowCount: (el) => gridEl(el).getAttribute('aria-rowcount'),
    headerInteractivity: (el) => headerEls(el).map((h) => !!clickableHeader(h)),
    customRowCount: (el) => el.querySelectorAll('[data-custom-row]').length,
    height: (el) => el.offsetHeight,
    width: (el) => el.offsetWidth,
    visible: (el) => isVisible(el),
    scrollTop: (el) => scrollWrapper(el).scrollTop,
    scrolled: (el) => scrollWrapper(el).scrollTop > 0,
    loading: (el) => !!el.querySelector('[class*=gridContentLoading]'),
    pagingText: (el) => el.querySelector('[class*=gridPaging]')?.textContent ?? '',
    buttonCount: (el) => el.querySelectorAll('button').length,
    hasPagingButtons: (el) => el.querySelectorAll('button').length >= 2,
    hasDndPlaceholder: (el) => !!el.querySelector('[class*=gridDndPlaceholder]'),
    dndPlaceholderLast: (el) => gridEl(el).lastElementChild.className.includes('gridDndPlaceholder'),
  })
  .actions({
    clickHeader: (interactor, header) => interactor.find(GridHeader(header)).click(),
    click: (interactor, { row = 0, column } = {}) => {
      const search = column ? { content: column } : { columnIndex: 0 };
      return interactor.find(GridCell({ row, ...search })).click();
    },
    scrollHeaderIntoView: (interactor, headerName) => interactor.perform((el) => {
      headerEls(el).find((h) => h.textContent.trim() === headerName)?.scrollIntoView();
    }),
    scrollBy: (interactor, { direction, value }) => interactor.perform((el) => {
      scrollWrapper(el).scrollBy({ [direction]: value });
    }),
    clickNextPagingButton: (interactor, label = 'Next') => interactor.find(Button(label)).click(),
    clickPreviousPagingButton: (interactor, label = 'Previous') => interactor.find(Button(label)).click(),
    clickLoadMoreButton: (interactor, label = 'Load more') => interactor.find(Button(label)).click(),
  });

export default Grid;
