<template>
  <dialog id="plan-dialog">
    <form id="plan-form">
      <h2 id="plan-title">Plan item</h2>
      <label
        >Work / element<input id="plan-name" required maxlength="200" />
      </label>
      <label>Location<input id="plan-location" maxlength="200" /> </label>
      <label
        >Plan / BIM reference<input id="plan-reference" maxlength="300" />
      </label>
      <label class="checkbox-label">
        <input id="plan-archived" type="checkbox" /> Archive (exclude from
        progress)</label
      >
      <p id="plan-error" role="status"></p>
      <div class="dialog-actions">
        <button type="button" class="quiet" data-close="plan-dialog">
          Cancel
        </button>
        <button class="send">Save</button>
      </div>
    </form>
  </dialog>
  <dialog id="observation-dialog">
    <form id="observation-form">
      <h2>Observation</h2>
      <p id="observation-item"></p>
      <label
        >Observed status<select id="observation-status">
          <option value="confirmed">Confirmed complete</option>
          <option value="needs_review">Needs review</option>
          <option value="not_done">Observed not done</option>
        </select>
      </label>
      <label
        >Observation / basis<textarea
          id="observation-note"
          rows="3"
          required
          minlength="3"
          maxlength="4000"
        ></textarea>
      </label>
      <label
        >Observed at<input
          id="observation-time"
          type="datetime-local"
          required
        />
      </label>
      <label
        >Recorded by<input id="observation-author" required maxlength="100" />
      </label>
      <div id="observation-files"></div>
      <small
        >Your observation determines this item's status. An AI answer alone is
        not proof of completed work.</small
      >
      <p id="observation-error" role="status"></p>
      <div class="dialog-actions">
        <button type="button" class="quiet" data-close="observation-dialog">
          Cancel
        </button>
        <button class="send">Save observation</button>
      </div>
    </form>
  </dialog>
  <dialog id="history-dialog">
    <h2>Observations</h2>
    <div id="observation-history"></div>
    <button type="button" class="quiet" data-close="history-dialog">
      Close
    </button>
  </dialog>
  <dialog id="activity-dialog" class="process-dialog">
    <div class="process-heading">
      <div>
        <h2>Work process</h2>
        <p id="process-state">AI Inspector is ready</p>
      </div>
      <button
        type="button"
        class="quiet"
        data-close="activity-dialog"
        aria-label="Close work process"
      >
        ×
      </button>
    </div>
    <div id="activity" class="process-timeline"></div>
  </dialog>
  <dialog id="progress4d-dialog" aria-label="4D progress">
    <div class="progress4d-toolbar">
      <strong>4D progress</strong>
      <button id="progress4d-close" type="button" class="quiet">Close</button>
    </div>
    <p id="progress4d-status" role="status"></p>
    <iframe
      id="progress4d-frame"
      title="4D progress and weekly models"
      referrerpolicy="no-referrer"
    >
    </iframe>
  </dialog>
</template>
