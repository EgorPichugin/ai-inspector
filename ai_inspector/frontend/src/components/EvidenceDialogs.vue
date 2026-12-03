<template>
  <dialog
    id="geometry-dialog"
    aria-label="AI Inspector inspection results"
  ></dialog>
  <dialog id="evidence-dialog" aria-labelledby="evidence-title">
    <div class="evidence-heading">
      <h2 id="evidence-title">Evidence</h2>
      <button
        type="button"
        class="quiet"
        data-close="evidence-dialog"
        aria-label="Close evidence"
      >
        ×
      </button>
    </div>
    <p id="evidence-claim"></p>
    <p id="evidence-status" role="status"></p>
    <img
      id="evidence-image"
      alt="Source region supporting this finding"
      hidden
    />
    <div class="dialog-actions">
      <button id="evidence-toggle" type="button" class="quiet" hidden>
        Show full image
      </button>
      <button id="evidence-retry" type="button" class="quiet" hidden>
        Try again
      </button>
    </div>
  </dialog>
</template>
