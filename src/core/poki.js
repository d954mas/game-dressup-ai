export function createPokiSdk() {
  const isLocal =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
  const forceFake = typeof window !== "undefined" && window.POKI_USE_FAKE_SDK;
  const sdk =
    typeof window !== "undefined" && window.PokiSDK && !forceFake ? window.PokiSDK : null;

  if (!sdk && (isLocal || forceFake)) {
    return createFakeSdk();
  }
  const ready = sdk?.init?.() ?? Promise.resolve();

  ready
    .then(() => {
      console.log("Poki SDK successfully initialized");
      sdk?.gameLoadingFinished?.();
    })
    .catch(() => {
      console.log("Poki SDK init failed, continue without ads");
    });

  return {
    ready,
    gameplayStart() {
      sdk?.gameplayStart?.();
    },
    gameplayStop() {
      sdk?.gameplayStop?.();
    },
    commercialBreak(onStart) {
      if (!sdk?.commercialBreak) {
        return Promise.resolve();
      }
      return sdk.commercialBreak(onStart);
    },
    rewardedBreak() {
      if (!sdk?.rewardedBreak) {
        return Promise.resolve(true);
      }
      return sdk.rewardedBreak();
    }
  };
}

function createFakeSdk() {
  const ready = Promise.resolve();
  ready.then(() => console.log("Fake Poki SDK initialized"));

  return {
    ready,
    gameplayStart() {
      console.log("Fake Poki gameplayStart");
    },
    gameplayStop() {
      console.log("Fake Poki gameplayStop");
    },
    commercialBreak(onStart) {
      console.log("Fake Poki commercialBreak");
      if (onStart) {
        onStart();
      }
      return new Promise((resolve) => setTimeout(resolve, 1200));
    },
    rewardedBreak() {
      console.log("Fake Poki rewardedBreak");
      return new Promise((resolve) => setTimeout(() => resolve(true), 1200));
    }
  };
}
