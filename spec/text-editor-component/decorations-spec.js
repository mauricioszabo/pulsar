const fs = require('fs');
const path = require('path');
const TextBuffer = require('@pulsar-edit/text-buffer');
const { Point } = TextBuffer;
const TextEditorComponent = require('../../src/text-editor-component');
const TextEditor = require('../../src/text-editor');

const SAMPLE_TEXT = fs.readFileSync(
  path.join(__dirname, '..', 'fixtures', 'sample.js'),
  'utf8'
);

class DummyElement extends HTMLElement {
  connectedCallback() {
    this.didAttach();
  }
}

const editors = [];
let verticalScrollbarWidth, horizontalScrollbarHeight;
describe('TextEditorComponent decorations', () => {
  let counter;
  beforeEach(() => {
    counter = 0;
    if (!window.customElements.get('text-editor-component-test-element')) {
      window.customElements.define(
        'text-editor-component-test-element',
        DummyElement
      );
    }
  })

  beforeEach(() => {
    jasmine.useRealClock();

    // Force scrollbars to be visible regardless of local system configuration
    const scrollbarStyle = document.createElement('style');
    scrollbarStyle.textContent =
      'atom-text-editor ::-webkit-scrollbar { -webkit-appearance: none }';
    jasmine.attachToDOM(scrollbarStyle);

    if (verticalScrollbarWidth == null) {
      const { component, element } = buildComponent({
        text: 'abcdefgh\n'.repeat(10),
        width: 30,
        height: 30
      });
      verticalScrollbarWidth = getVerticalScrollbarWidth(component);
      horizontalScrollbarHeight = getHorizontalScrollbarHeight(component);
      element.remove();
    }
  });

  afterEach(() => {
    for (const editor of editors) {
      editor.destroy();
    }
    editors.length = 0;
  });

  describe('inlay decorations', () => {
    function createInlayDecoration(
      { editor, text, range, width, height, position, order, invalidate } = {}
    ) {
      if(text) {
        range = editor.getBuffer().findSync(text);
      }
      const marker = editor.markBufferRange(range, {
        invalidate: invalidate || 'never'
      });
      const item = document.createElement('div');
      item.style.display = 'inline-block';
      item.style.width = (width != null ? width : 30) + 'px';
      item.style.height = (height != null ? height : 10) + 'px';
      item.innerText = `INLAY ${++counter}`;
      const decoration = editor.decorateMarker(marker, {
        type: 'inlay',
        item,
        position,
        order
      });
      return { item, decoration, marker };
    }

    it('renders a before-inlay just before the marker start, and an after-inlay just after the marker end', async () => {
      const { component, editor } = buildComponent();

      createInlayDecoration({editor, text: 'quic', position: 'before'});
      createInlayDecoration({editor, text: 'quic', position: 'after'});
      await component.getNextUpdatePromise();

      expect(normalizeElements(lineNodeForScreenRow(component, 0))).toEqual([
        "line", "var ",
        ["inlay-decoration", "INLAY 1"],
        "quic",
        ["inlay-decoration", "INLAY 2"],
        "ksort = function () {"
      ])
    });

    it("doesn't grow the row height when the inlay item is taller than a line", async () => {
      const { component, editor } = buildComponent();
      const lineHeightBefore = component.getLineHeight();

      createInlayDecoration({editor, text: 'q', position: 'after', height: 200});
      await component.getNextUpdatePromise();

      const lineNode = lineNodeForScreenRow(component, 0);
      expect(lineNode.getBoundingClientRect().height).toBeNear(
        lineHeightBefore
      );
      expect(component.getLineHeight()).toBe(lineHeightBefore);
      assertLinesAreAlignedWithLineNumbers(component);
    });

    it('pushes the text after an inlay to the right by the width of the item', async () => {
      const { component, editor } = buildComponent();

      const originalLeft = component.pixelPositionForScreenPosition({row: 0, column: 8})
        .left;

      const { item } = createInlayDecoration({editor, text: 'q', position: 'before', width: 40});
      await component.getNextUpdatePromise();

      const newLeft = component.pixelPositionForScreenPosition(Point(0, 8)).left;
      expect(newLeft - originalLeft).toBeNear(item.offsetWidth);
    });

    it('places the cursor next to the inline depending if position is before or after', async () => {
      const { component, editor } = buildComponent();

      const beforeInlaySize = 20;
      const { decoration } = createInlayDecoration({
        editor, range: [[0, 1], [0, 1]],
        position: 'before', width: beforeInlaySize
      });
      await component.getNextUpdatePromise();

      expect(cursorPixelPosition(editor)).toEqual(characters(component, 0));
      editor.moveRight(1)
      expect(cursorPixelPosition(editor)).toEqual(characters(component, 1) + beforeInlaySize);

      decoration.destroy();
      await component.getNextUpdatePromise();
      expect(cursorPixelPosition(editor)).toEqual(characters(component, 1));

      const afterInlaySize = 30;
      createInlayDecoration({
        editor, range: [[0, 1], [0, 1]],
        position: 'after', width: afterInlaySize
      });
      await component.getNextUpdatePromise();
      expect(cursorPixelPosition(editor)).toEqual(characters(component, 1));

      editor.moveRight(1)
      expect(cursorPixelPosition(editor)).toEqual(characters(component, 2) + afterInlaySize);
    });

    it('orders same-column inlays by "order" then by creation order, before-inlays first', async () => {
      const { component, editor } = buildComponent();

      createInlayDecoration({editor, text: 'quick', position: 'before', order: 2});
      createInlayDecoration({editor, text: 'quick', position: 'before', order: 1});
      createInlayDecoration({editor, text: 'quick', position: 'before'});
      await component.getNextUpdatePromise();
      expect(normalizeElements(lineNodeForScreenRow(component, 0))).toEqual([
        "line", "var ",
        ["inlay-decoration", "INLAY 2"],
        ["inlay-decoration", "INLAY 1"],
        ["inlay-decoration", "INLAY 3"],
        "quicksort = function () {"
      ])
    });

    it('removes the item when the decoration is destroyed', async () => {
      const { component, editor } = buildComponent();

      const { decoration } = createInlayDecoration({editor, text: 'quic', position: 'before'});
      await component.getNextUpdatePromise();
      expect(normalizeElements(lineNodeForScreenRow(component, 0))).toEqual([
        "line", "var ",
        ["inlay-decoration", "INLAY 1"],
        "quicksort = function () {"
      ])

      decoration.destroy()
      await component.getNextUpdatePromise();
      expect(normalizeElements(lineNodeForScreenRow(component, 0))).toEqual([
        "line", "var quicksort = function () {"
      ])
    });

    it('moves the item along with the marker', async () => {
      const { component, editor } = buildComponent();

      const { marker } = createInlayDecoration({
        editor, range: [[0, 4], [0, 4]], position: 'after'
      });
      await component.getNextUpdatePromise();
      expect(normalizeElements(lineNodeForScreenRow(component, 0))).toEqual([
        "line", "var ",
        ["inlay-decoration", "INLAY 1"],
        "quicksort = function () {"
      ])

      marker.setHeadBufferPosition([0, 2]);
      marker.setTailBufferPosition([0, 2]);
      await component.getNextUpdatePromise();
      expect(normalizeElements(lineNodeForScreenRow(component, 0))).toEqual([
        "line", "va",
        ["inlay-decoration", "INLAY 1"],
        "r quicksort = function () {"
      ])
    });

    it('does not leave the item in a pooled node when its row scrolls out of view and back', async () => {
      const editor = buildEditor({ autoHeight: false });
      const { component, element } = buildComponent({ editor, rowsPerTile: 3 });
      element.style.height = 4 * component.getLineHeight() + 'px';
      await component.getNextUpdatePromise();

      const { item } = createInlayDecoration({editor, range: [[0, 4], [0, 4]], position: 'after'});
      await component.getNextUpdatePromise();
      expect(item.parentElement).not.toBeNull();

      await setScrollTop(component, 15 * component.getLineHeight());
      expect(item.parentElement).toBeNull();

      await setScrollTop(component, 0);
      expect(lineNodeForScreenRow(component, 0).contains(item)).toBe(true);
    });

    it('updates horizontal pixel positions after the item is resized', async () => {
      const { component, editor } = buildComponent();

      const { item } = createInlayDecoration({
        editor, range: [[0, 1], [0, 1]],
        position: 'before',
        width: 20
      });
      await component.getNextUpdatePromise();

      editor.moveRight(1)
      expect(cursorPixelPosition(editor)).toEqual(characters(component, 1) + 20);

      item.style.width = '60px';
      await component.getNextUpdatePromise();
      expect(cursorPixelPosition(editor)).toEqual(characters(component, 1) + 60);
    });

    it('does not move the cursor when clicking on an inlay decoration', async () => {
      const { component, editor } = buildComponent();

      const { item } = createInlayDecoration({
        editor, range: [[4, 0], [4, 0]],
        position: 'after'
      });
      await component.getNextUpdatePromise();

      const itemClientRect = item.getBoundingClientRect();
      component.didMouseDownOnContent({
        target: item,
        detail: 1,
        button: 0,
        clientX: itemClientRect.left,
        clientY: itemClientRect.top
      });
      expect(editor.getCursorScreenPosition()).toEqual([0, 0]);
    });
  });
});

function buildEditor(params = {}) {
  const text = params.text != null ? params.text : SAMPLE_TEXT;
  const buffer = new TextBuffer({ text });
  const editorParams = { buffer, readOnly: params.readOnly };
  if (params.height != null) params.autoHeight = false;
  for (const paramName of [
    'mini',
    'autoHeight',
    'autoWidth',
    'lineNumberGutterVisible',
    'showLineNumbers',
    'placeholderText',
    'softWrapped',
    'scrollSensitivity'
  ]) {
    if (params[paramName] != null) editorParams[paramName] = params[paramName];
  }
  atom.grammars.autoAssignLanguageMode(buffer);
  const editor = new TextEditor(editorParams);
  editor.testAutoscrollRequests = [];
  editor.onDidRequestAutoscroll(request => {
    editor.testAutoscrollRequests.push(request);
  });
  editors.push(editor);
  return editor;
}

function buildComponent(params = {}) {
  const editor = params.editor || buildEditor(params);
  const component = new TextEditorComponent({
    model: editor,
    rowsPerTile: params.rowsPerTile,
    updatedSynchronously: params.updatedSynchronously || false,
    platform: params.platform,
    chromeVersion: params.chromeVersion
  });
  const { element } = component;
  if (!editor.getAutoHeight()) {
    element.style.height = params.height ? params.height + 'px' : '600px';
  }
  if (!editor.getAutoWidth()) {
    element.style.width = params.width ? params.width + 'px' : '800px';
  }
  if (params.attach !== false) jasmine.attachToDOM(element);
  return { component, element, editor };
}

function lineNumberNodeForScreenRow(component, row) {
  const gutterElement =
    component.refs.gutterContainer.refs.lineNumberGutter.element;
  const tileStartRow = component.tileStartRowForRow(row);
  const tileIndex = component.renderedTileStartRows.indexOf(tileStartRow);
  return gutterElement.children[tileIndex + 1].children[row - tileStartRow];
}

function lineNodeForScreenRow(component, row) {
  const renderedScreenLine = component.renderedScreenLineForRow(row);
  return component.lineComponentsByScreenLineId.get(renderedScreenLine.id)
    .element;
}

function setScrollTop(component, scrollTop) {
  component.setScrollTop(scrollTop);
  component.scheduleUpdate();
  return component.getNextUpdatePromise();
}

function getHorizontalScrollbarHeight(component) {
  const element = component.refs.horizontalScrollbar.element;
  return element.offsetHeight - element.clientHeight;
}

function getVerticalScrollbarWidth(component) {
  const element = component.refs.verticalScrollbar.element;
  return element.offsetWidth - element.clientWidth;
}

function assertLinesAreAlignedWithLineNumbers(component) {
  const startRow = component.getRenderedStartRow();
  const endRow = component.getRenderedEndRow();
  for (let row = startRow; row < endRow; row++) {
    const lineNode = lineNodeForScreenRow(component, row);
    const lineNumberNode = lineNumberNodeForScreenRow(component, row);
    expect(lineNumberNode.getBoundingClientRect().top).toBeNear(
      lineNode.getBoundingClientRect().top
    );
  }
}

function normalizeElements(tag, nodes=['line']) {
  if(!tag.tagName) {
    nodes.push(tag.textContent);
  } else {
    [...tag.childNodes].forEach(node => {
      if(node.classList?.contains('inlay-decoration')) {
        const decorationNodes = normalizeElements(node, ['inlay-decoration']);
        nodes.push(decorationNodes);
      } else {
        normalizeElements(node, nodes);
      }
    })
  }
  return nodes;
}

function characters(component, numberChars) {
  return Math.round(component.getBaseCharacterWidth() * numberChars);
}

function cursorPixelPosition(editor) {
  return editor.getElement().pixelPositionForScreenPosition(
    editor.getCursorScreenPosition()
  ).left;
}
