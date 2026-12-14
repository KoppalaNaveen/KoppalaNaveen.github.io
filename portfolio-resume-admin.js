(function () {
  const MAX_RESUME_BYTES = 25 * 1024 * 1024;
  const fileInput = document.getElementById('resumeFileInput');
  const status = document.getElementById('resumeManagementStatus');
  const emptyState = document.getElementById('resumeEmptyState');
  const currentDetails = document.getElementById('currentResumeDetails');
  const pendingDetails = document.getElementById('pendingResumeDetails');
  const chooseButton = document.getElementById('chooseResumeButton');
  const saveButton = document.getElementById('saveResumeButton');
  const confirmationDialog = document.getElementById('resumeConfirmationDialog');
  let currentPreviewUrl = '';
  let pendingPreviewUrl = '';
  let pendingFile = null;
  let pendingBytes = null;
  let activeConfirmation = null;
  let activeResumeMetadata = null;
  const resumeChannel = typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('portfolio-resume-updates')
    : null;

  function showStatus(message, isError) {
    status.textContent = message;
    status.classList.toggle('is-error', Boolean(isError));
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
  }

  function hasPdfHeader(bytes) {
    const header = new TextDecoder().decode(bytes.subarray(0, Math.min(1024, bytes.length)));
    return header.includes('%PDF-');
  }

  function sameBytes(left, right) {
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) return false;
    }
    return true;
  }

  function clearPending() {
    pendingFile = null;
    pendingBytes = null;
    fileInput.value = '';
    pendingDetails.hidden = true;
    document.getElementById('pendingResumePreview').removeAttribute('src');
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    pendingPreviewUrl = '';
  }

  function setConfirmation(title, message, label, danger) {
    document.getElementById('resumeConfirmationTitle').textContent = title;
    document.getElementById('resumeConfirmationMessage').textContent = message;
    const confirmButton = document.getElementById('confirmResumeActionButton');
    confirmButton.textContent = label;
    confirmButton.classList.toggle('button-danger', Boolean(danger));
    confirmButton.classList.toggle('button-primary', !danger);
    confirmationDialog.showModal();
    return new Promise((resolve) => {
      activeConfirmation = resolve;
    });
  }

  function finishConfirmation(answer) {
    if (!activeConfirmation) return;
    const resolve = activeConfirmation;
    activeConfirmation = null;
    confirmationDialog.close();
    resolve(answer);
  }

  document.getElementById('confirmResumeActionButton').addEventListener('click', () => finishConfirmation(true));
  document.getElementById('cancelResumeActionButton').addEventListener('click', () => finishConfirmation(false));
  confirmationDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finishConfirmation(false);
  });
  confirmationDialog.addEventListener('click', (event) => {
    if (event.target === confirmationDialog) finishConfirmation(false);
  });

  async function renderCurrentResume() {
    const currentPreview = document.getElementById('currentResumePreview');
    const downloadLink = document.getElementById('downloadCurrentResumeButton');
    if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
    currentPreviewUrl = '';
    currentPreview.removeAttribute('src');
    downloadLink.removeAttribute('href');
    downloadLink.removeAttribute('download');

    const resume = await PortfolioStore.getResume();
    const metadata = resume.metadata;
    const asset = resume.asset;
    activeResumeMetadata = metadata;
    if (!metadata) {
      emptyState.hidden = false;
      currentDetails.hidden = true;
      chooseButton.textContent = 'Upload Resume';
      return;
    }

    emptyState.hidden = true;
    currentDetails.hidden = false;
    chooseButton.textContent = 'Replace Resume';
    document.getElementById('currentResumeFilename').textContent = metadata.filename || 'Resume PDF';
    document.getElementById('currentResumeSize').textContent = formatSize(metadata.size || 0);
    document.getElementById('currentResumeUploaded').textContent = formatDate(metadata.uploadedAt);
    document.getElementById('currentResumeUpdated').textContent = formatDate(metadata.updatedAt);

    const hasRemoteUrl = Boolean(asset && typeof asset.url === 'string' && /^https?:\/\//i.test(asset.url));
    const verified = Boolean(
      asset &&
      asset.type === 'application/pdf' &&
      (hasRemoteUrl || (
        asset.blob instanceof Blob &&
        asset.blob.type === 'application/pdf' &&
        asset.blob.size === metadata.size &&
        hasPdfHeader(new Uint8Array(await asset.blob.slice(0, 1024).arrayBuffer()))
      ))
    );
    const resumeStatus = document.getElementById('currentResumeStatus');
    if (!verified) {
      resumeStatus.textContent = 'Unavailable or corrupted';
      resumeStatus.classList.add('is-error');
      downloadLink.hidden = true;
      currentPreview.hidden = true;
      showStatus('Resume metadata exists, but its PDF asset is missing or could not be verified.', true);
      return;
    }

    resumeStatus.textContent = 'Saved and verified';
    resumeStatus.classList.remove('is-error');
    currentPreviewUrl = PortfolioStore.resolveAssetUrl(asset);
    currentPreview.src = currentPreviewUrl;
    currentPreview.hidden = false;
    downloadLink.href = currentPreviewUrl;
    downloadLink.download = metadata.filename || 'resume.pdf';
    downloadLink.hidden = false;
    if (PortfolioStore.bindCrossOriginDownload) {
      PortfolioStore.bindCrossOriginDownload(downloadLink);
    }
    showStatus('', false);
  }

  async function handleSelectedFile(file) {
    clearPending();
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) || file.type !== 'application/pdf') {
      showStatus('Choose a file with a .pdf extension and application/pdf MIME type.', true);
      return;
    }
    if (file.size < 1 || file.size > MAX_RESUME_BYTES) {
      showStatus(`The Resume PDF must be no larger than ${formatSize(MAX_RESUME_BYTES)}.`, true);
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!hasPdfHeader(bytes)) {
      showStatus('The selected file does not contain a valid PDF header.', true);
      return;
    }
    pendingFile = file;
    pendingBytes = bytes;
    pendingPreviewUrl = URL.createObjectURL(file);
    document.getElementById('pendingResumeFilename').textContent = `${file.name} · ${formatSize(file.size)}`;
    document.getElementById('pendingResumePreview').src = pendingPreviewUrl;
    pendingDetails.hidden = false;
    showStatus('Review the selected PDF, then choose Save Selected Resume.', false);
  }

  chooseButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    handleSelectedFile(file).catch((error) => {
      clearPending();
      showStatus(error.message || 'The selected PDF could not be read.', true);
    });
  });

  document.getElementById('cancelResumeButton').addEventListener('click', () => {
    clearPending();
    showStatus('', false);
  });

  saveButton.addEventListener('click', async () => {
    if (!pendingFile || !pendingBytes) {
      showStatus('Choose and preview a valid PDF before saving.', true);
      return;
    }
    const replacing = Boolean(activeResumeMetadata);
    const confirmed = await setConfirmation(
      replacing ? 'Replace current Resume?' : 'Upload this Resume?',
      replacing
        ? `Replace "${activeResumeMetadata.filename}" with "${pendingFile.name}"? The current file remains active unless the new PDF is saved and verified.`
        : `Save "${pendingFile.name}" as the current public Resume PDF?`,
      replacing ? 'Replace Resume' : 'Upload Resume',
      false
    );
    if (!confirmed) return;

    saveButton.disabled = true;
    chooseButton.disabled = true;
    let stagedAssetId = null;
    let activated = false;
    try {
      const current = await PortfolioStore.getResume();
      if (current.asset && current.asset.blob instanceof Blob) {
        const currentBytes = new Uint8Array(await current.asset.blob.arrayBuffer());
        if (sameBytes(currentBytes, pendingBytes)) {
          throw new Error('This PDF is already saved as the current Resume; no duplicate was created.');
        }
      }
      const now = new Date().toISOString();
      stagedAssetId = globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function'
        ? `resume-${globalThis.crypto.randomUUID()}`
        : `resume-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      const blob = new Blob([pendingBytes], { type: 'application/pdf' });
      await PortfolioStore.saveResumeAsset({
        id: stagedAssetId,
        ownerId: 'resume',
        role: 'resume',
        name: pendingFile.name,
        type: 'application/pdf',
        blob
      });

      const savedAsset = await PortfolioStore.getAsset(stagedAssetId);
      const savedHasUrl = Boolean(savedAsset && typeof savedAsset.url === 'string' && /^https?:\/\//i.test(savedAsset.url));
      if (!savedAsset || savedAsset.type !== 'application/pdf' ||
          (!savedHasUrl && (!savedAsset.blob ||
            savedAsset.blob.size !== pendingBytes.length ||
            !sameBytes(new Uint8Array(await savedAsset.blob.arrayBuffer()), pendingBytes)))) {
        throw new Error('The saved PDF failed its integrity check. The current Resume was kept.');
      }
      const metadata = {
        assetId: stagedAssetId,
        filename: pendingFile.name,
        mimeType: 'application/pdf',
        size: pendingBytes.length,
        uploadedAt: current.metadata && current.metadata.uploadedAt || now,
        updatedAt: now
      };
      await PortfolioStore.activateResume(metadata);
      activated = true;
      clearPending();
      await renderCurrentResume();
      if (resumeChannel) resumeChannel.postMessage('resume-changed');
      showStatus(`Resume "${metadata.filename}" was saved and verified.`, false);
    } catch (error) {
      if (stagedAssetId && !activated) {
        try {
          await PortfolioStore.deleteResumeAsset(stagedAssetId);
        } catch (cleanupError) {
          console.error('The uncommitted Resume asset could not be cleaned up.', cleanupError);
        }
      }
      showStatus(error.message || 'The Resume could not be saved.', true);
    } finally {
      saveButton.disabled = false;
      chooseButton.disabled = false;
    }
  });

  document.getElementById('deleteResumeButton').addEventListener('click', async () => {
    if (!activeResumeMetadata) return;
    const confirmed = await setConfirmation(
      'Delete current Resume?',
      `Permanently delete "${activeResumeMetadata.filename}" from this browser? Public Resume links will return to the unavailable message.`,
      'Delete Resume',
      true
    );
    if (!confirmed) return;
    try {
      await PortfolioStore.deleteResume();
      clearPending();
      await renderCurrentResume();
      if (resumeChannel) resumeChannel.postMessage('resume-changed');
      showStatus('The Resume was deleted from this browser.', false);
    } catch (error) {
      showStatus(error.message || 'The Resume could not be deleted.', true);
    }
  });

  renderCurrentResume().catch((error) => {
    showStatus(error.message || 'Resume details could not be loaded from IndexedDB.', true);
  });

  window.addEventListener('pagehide', () => {
    if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    if (resumeChannel) resumeChannel.close();
  });
})();
