<template>
  <div class="composer-wrap">
    <div id="suggestions" class="suggestions"></div>
    <div
      id="resize-composer"
      class="row-resizer"
      role="separator"
      tabindex="0"
      aria-label="Message input height"
      aria-orientation="horizontal"
    ></div>
    <form id="chat-form" class="composer">
      <label class="sr-only" for="message">Message AI Inspector</label>
      <textarea
        id="message"
        required
        maxlength="8000"
        rows="2"
        placeholder="Ask AI Inspector, or describe what you want to capture…"
      ></textarea>
      <div id="document-context" hidden>
        <span> </span>
        <button id="clear-document-context" type="button" class="quiet">
          ×
        </button>
      </div>
      <div id="selected-files" class="selected-files"></div>
      <div class="composer-bottom">
        <button
          id="attach-file"
          class="attach-button"
          type="button"
          title="Attach files"
          aria-label="Attach files"
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M12 5v14M5 12h14"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>
        </button>
        <input id="file-input" type="file" multiple hidden />
        <input id="room" type="hidden" value="unspecified" />
        <button id="voice-input" type="button" class="quiet" hidden>
          Voice
        </button>
        <button id="send" class="send" title="Send message">Send</button>
        <button id="resume" class="send" type="button" hidden>Resume ↻</button>
      </div>
    </form>
    <div class="composer-note">
      <span id="run-status">Ready when you are.</span>
    </div>
  </div>
</template>
