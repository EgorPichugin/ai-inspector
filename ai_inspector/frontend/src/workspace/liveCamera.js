export function createLiveCamera({ $, api, projectId }) {
  let cameraTicket = 0;
  const cameraDialog = $("camera-full");
  async function watchCamera(job) {
    const ticket = ++cameraTicket;
    const path = "/v1/chats/" + projectId() + "/project/go2/" + job + "/camera";
    const image = $("camera-image"),
      caption = $("camera-caption");
    image.hidden = true;
    caption.textContent = "Connecting to Go2…";
    cameraDialog.showModal();
    let currentUrl = null;
    try {
      while (ticket === cameraTicket && cameraDialog.open) {
        const blob = await api(path, { blob: true });
        if (ticket !== cameraTicket || !cameraDialog.open) break;
        if (blob.size) {
          const previous = currentUrl;
          currentUrl = URL.createObjectURL(blob);
          image.src = currentUrl;
          image.hidden = false;
          caption.textContent = "Go2 · Live";
          if (previous) URL.revokeObjectURL(previous);
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    } catch (error) {
      if (ticket === cameraTicket && cameraDialog.open) {
        caption.textContent =
          error.status === 404 ? "Live view ended" : error.message;
        image.hidden = true;
      }
    } finally {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    }
  }
  $("dismiss-camera").onclick = () => cameraDialog.close();
  cameraDialog.onclose = () => {
    cameraTicket++;
    $("camera-image").removeAttribute("src");
  };
  return watchCamera;
}
