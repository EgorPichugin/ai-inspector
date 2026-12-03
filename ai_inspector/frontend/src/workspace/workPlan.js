export function setupWorkPlan(
  context,
  {
    $,
    node,
    bar,
    uid,
    post,
    notify,
    timestamp,
    chosenFiles,
    workspacePath,
    loadWorkspace,
    downloadBlob,
    setBusy,
  },
) {
  let planEditing, observationEditing, importRequest;
  const workLabels = {
    confirmed: "Confirmed",
    needs_review: "Needs review",
    not_done: "Observed not done",
    no_data: "No observations",
  };
  function renderProgress() {
    const progress = context.workspace?.progress,
      items = (context.workspace?.items || []).filter((i) => !i.deleted);
    $("plan-summary").replaceChildren();
    $("plan-items").replaceChildren();
    if (!progress?.total)
      $("plan-summary").append(
        node(
          "p",
          "muted",
          "Add planned work manually or import a CSV / JSON plan.",
        ),
      );
    else {
      $("plan-summary").append(
        node(
          "div",
          "progress-total",
          `${progress.counts.confirmed} / ${progress.total}`,
        ),
        node(
          "p",
          "progress-note",
          `${progress.confirmed_percent}% of planned items confirmed by operator observations. Each item has equal weight.`,
        ),
      );
      for (const [status, count] of Object.entries(progress.counts))
        $("plan-summary").append(
          bar(workLabels[status], count, progress.total, ""),
        );
      $("plan-summary").append(
        node(
          "p",
          "progress-note",
          "No observations does not mean work is unfinished.",
        ),
      );
    }
    for (const item of items) {
      const card = node("div", "plan-item");
      card.append(
        node("strong", "", item.title),
        node(
          "small",
          "",
          `${item.location}${item.location ? " · " : ""}${workLabels[item.status]}`,
        ),
      );
      const actions = node("div", "plan-item-actions");
      for (const [label, fn] of [
        ["Observe", () => openObservation(item)],
        ["History", () => openHistory(item)],
        ["Edit", () => openPlan(item)],
      ]) {
        const button = node("button", "quiet", label);
        button.type = "button";
        button.disabled = context.busy;
        button.addEventListener("click", fn);
        actions.append(button);
      }
      card.append(actions);
      $("plan-items").append(card);
    }
    const archived = (context.workspace?.items || []).filter((i) => i.deleted);
    if (archived.length) {
      const details = node("details");
      details.append(node("summary", "muted", `Archived (${archived.length})`));
      for (const item of archived) {
        const button = node("button", "quiet", item.title);
        button.addEventListener("click", () => openPlan(item));
        details.append(button);
      }
      $("plan-items").append(details);
    }
  }
  async function openPlan(item = null) {
    if (context.busy) return;
    setBusy(true);
    try {
      if (!context.chatId) throw Error("Create a chat first.");
      planEditing = item || { item_id: uid(), revision: 0 };
      $("plan-form").reset();
      $("plan-name").value = item?.title || "";
      $("plan-location").value = item?.location || "";
      $("plan-reference").value = item?.reference || "";
      $("plan-archived").checked = !!item?.deleted;
      $("plan-error").textContent = "";
      $("plan-dialog").showModal();
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }
  function openObservation(item) {
    observationEditing = { item_id: item.item_id, id: uid(), body: null };
    $("observation-form").reset();
    $("observation-item").textContent = item.title;
    const time = new Date();
    $("observation-time").value = new Date(
      time - time.getTimezoneOffset() * 60000,
    )
      .toISOString()
      .slice(0, 16);
    $("observation-error").textContent = "";
    $("observation-files").replaceChildren(
      node("small", "", "Evidence (optional for a direct human observation)"),
    );
    for (const file of (context.workspace?.files || []).filter(
      (f) => !f.deleted,
    )) {
      const label = node("label", "checkbox-label");
      const check = node("input");
      check.type = "checkbox";
      check.value = file.file_id;
      check.checked = chosenFiles.has(file.file_id);
      label.append(check, document.createTextNode(file.name));
      $("observation-files").append(label);
    }
    $("observation-dialog").showModal();
  }
  function openHistory(item) {
    $("observation-history").replaceChildren(node("strong", "", item.title));
    const observations = (context.workspace?.observations || [])
      .filter((o) => o.item_id === item.item_id)
      .sort((a, b) => b.observed_at.localeCompare(a.observed_at));
    if (!observations.length)
      $("observation-history").append(
        node("p", "muted", "No observations recorded."),
      );
    for (const observation of observations) {
      const record = node(
        "div",
        "observation-record",
        `${workLabels[observation.status]}${observation.withdrawn ? " · Withdrawn" : ""}\n${timestamp(observation.observed_at)} · ${observation.author}\n${observation.note}`,
      );
      for (const evidence of observation.evidence || [])
        record.append(
          node("small", "", `\n${evidence.name} · ${evidence.origin}`),
        );
      if (!observation.withdrawn) {
        const withdraw = node("button", "quiet", "Withdraw observation");
        withdraw.addEventListener("click", async () => {
          if (
            !confirm(
              "Withdraw this observation? It remains in history; the item will use the latest remaining observation.",
            )
          )
            return;
          withdraw.disabled = true;
          try {
            await post(
              `${workspacePath()}/observations/${observation.observation_id}/withdraw`,
              {},
            );
            await loadWorkspace();
            openHistory(item);
          } catch (error) {
            notify(error.message);
            withdraw.disabled = false;
          }
        });
        record.append(document.createElement("br"), withdraw);
      }
      $("observation-history").append(record);
    }
    if (!$("history-dialog").open) $("history-dialog").showModal();
  }
  $("add-plan-item").addEventListener("click", () => openPlan());
  $("plan-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (context.busy) return;
    setBusy(true);
    event.submitter.disabled = true;
    try {
      await post(`${workspacePath()}/plan/${planEditing.item_id}`, {
        revision: planEditing.revision,
        title: $("plan-name").value,
        location: $("plan-location").value,
        reference: $("plan-reference").value,
        deleted: $("plan-archived").checked,
      });
      $("plan-dialog").close();
      await loadWorkspace();
    } catch (error) {
      $("plan-error").textContent = error.message;
    } finally {
      setBusy(false);
      event.submitter.disabled = false;

    }
  });
  $("observation-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (context.busy) return;
    const files = [
      ...$("observation-files").querySelectorAll("input:checked"),
    ].map((input) => input.value);
    if (files.length > 8) {
      $("observation-error").textContent = "Select up to 8 evidence files.";
      return;
    }
    setBusy(true);
    event.submitter.disabled = true;
    if (!observationEditing.body)
      observationEditing.body = {
        item_id: observationEditing.item_id,
        status: $("observation-status").value,
        note: $("observation-note").value,
        author: $("observation-author").value,
        observed_at: new Date($("observation-time").value).toISOString(),
        file_ids: files,
      };
    try {
      await post(
        `${workspacePath()}/observations/${observationEditing.id}`,
        observationEditing.body,
      );
      $("observation-dialog").close();
      await loadWorkspace();
    } catch (error) {
      $("observation-error").textContent = error.message;
      if (error.status === 422) observationEditing.body = null;
    } finally {
      setBusy(false);
      event.submitter.disabled = false;

    }
  });

  $("plan-template").addEventListener("click", () =>
    downloadBlob(
      new Blob(["title,location,reference\n"], { type: "text/csv" }),
      "plan-template.csv",
    ),
  );
  $("import-plan").addEventListener("click", async () => {
    if (context.busy) return;
    if (chosenFiles.size !== 1) {
      notify(
        "Select one uploaded CSV or JSON file in Files. Required column: title. Optional: location, reference.",
      );
      return;
    }
    const file_id = [...chosenFiles][0];
    if (!importRequest || importRequest.file_id !== file_id) {
      if (
        !confirm(
          "Add the rows from the selected plan to this conversation? Existing items are kept.",
        )
      )
        return;
      importRequest = { request_id: uid(), file_id };
    }
    setBusy(true);
    try {
      const result = await post(
        `${workspacePath()}/plan-import`,
        importRequest,
      );
      await loadWorkspace();
      notify(
        `${result.imported} plan items imported. No work is marked complete until an observation is recorded.`,
      );
      importRequest = null;
    } catch (error) {
      notify(error.message);
      if (error.status === 422) importRequest = null;
    } finally {
      setBusy(false);
    }
  });

  return renderProgress;
}
