<template>
  <header>
    <div class="building-header">
      <button id="nav-open" aria-label="Open sidebar" title="Open sidebar">
        ☰
      </button>
      <strong id="building-name">Inspector</strong>
    </div>
    <button id="projects-open" class="quiet" aria-haspopup="dialog" disabled>
      Attach files
    </button>
    <span id="document-name" class="sr-only">Project documents</span>
    <div class="header-right">
      <label class="ui-scale-label" hidden
        >UI
        <select id="ui-scale" aria-label="Interface scale">
          <option value="0.85">85%</option>
          <option value="1" selected>100%</option>
          <option value="1.15">115%</option>
          <option value="1.3">130%</option>
        </select>
      </label>
      <button id="reset-layout" class="quiet" type="button" hidden>
        Reset layout
      </button>
      <span id="connection" class="connection" role="status" hidden
        >Connection lost</span
      >
    </div>
  </header>
</template>
