const fs = require("node:fs");
const path = require("node:path");
const pkg = require("./package.json");
const withAndroidAsyncStorageSize = require("./plugins/with-android-async-storage-size");
const withAndroidDisableViewPreallocation = require("./plugins/with-android-disable-view-preallocation");
const withAndroidIgnoreBoldText = require("./plugins/with-android-ignore-bold-text");
const withAndroidOptionalCamera = require("./plugins/with-android-optional-camera");
const withAndroidProfileable = require("./plugins/with-android-profileable");
const withAndroidSplashWindowBackground = require("./plugins/with-android-splash-window-background");
const withAndroidTransparentNavigationBar = require("./plugins/with-android-transparent-navigation-bar");
const withFdroidAutolinking = require("./plugins/with-fdroid-autolinking");
const withFshReleaseSigning = require("./plugins/with-fsh-release-signing");
const withPasteInput = require("./plugins/with-paste-input");
const withAndroidScroll = require("./modules/paseo-scroll/app.plugin");
const withAndroidDisplayMetrics = require("./modules/paseo-display-metrics/app.plugin");
const withAndroidSavedState = require("./modules/paseo-saved-state/app.plugin");
const { getAppConfigVersion } = require("./native-release-version");

function readTrimmedEnv(key) {
  const value = process.env[key];
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const cameraPermission =
  "Allow $(PRODUCT_NAME) to access your camera to take photo attachments and scan pairing QR codes.";

function resolveSecretFile(params) {
  const fromEnv = readTrimmedEnv(params.envKey);
  if (fromEnv) {
    return fromEnv;
  }

  const fallbackAbsolutePath = path.resolve(__dirname, params.fallbackRelativePath);
  if (fs.existsSync(fallbackAbsolutePath)) {
    return params.fallbackRelativePath;
  }

  return undefined;
}

function resolveBuildProfile(isFdroidBuild, appVariant) {
  if (isFdroidBuild) {
    return {
      androidPermissions: [
        "RECORD_AUDIO",
        "android.permission.RECORD_AUDIO",
        "android.permission.MODIFY_AUDIO_SETTINGS",
        "CAMERA",
        "android.permission.CAMERA",
      ],
      cameraPlugins: [],
      fdroidPlugins: [withFdroidAutolinking],
      notificationPlugins: [],
    };
  }

  return {
    androidPermissions: [
      "RECORD_AUDIO",
      "android.permission.RECORD_AUDIO",
      "android.permission.MODIFY_AUDIO_SETTINGS",
      "CAMERA",
      "android.permission.CAMERA",
    ],
    cameraPlugins: [
      [
        "expo-camera",
        {
          cameraPermission,
        },
      ],
    ],
    fdroidPlugins: [],
    notificationPlugins: [
      [
        "expo-notifications",
        {
          icon: "./assets/images/notification-icon.png",
          color: "#20744A",
          // Lets the daemon's silent push remove read agents' notifications (best-effort on iOS).
          enableBackgroundRemoteNotifications: true,
          // FSH fork: fsh-ios.yml signs App Store builds itself, so push must use APNs
          // production. Upstream's EAS builds pick this per profile.
          ...(appVariant === "fsh" ? { mode: "production" } : {}),
        },
      ],
    ],
  };
}

function resolveVariant(appVariant, isAndroidNightly) {
  if (isAndroidNightly) {
    return {
      name: "Paseo Nightly",
      packageId: "sh.paseo.nightly",
      googleServicesFile: resolveSecretFile({
        envKey: "GOOGLE_SERVICES_FILE_NIGHTLY",
        fallbackRelativePath: "./.secrets/google-services.nightly.json",
      }),
      googleServiceInfoPlist: undefined,
    };
  }

  const variants = {
    production: {
      name: "Paseo",
      packageId: "sh.paseo",
      googleServicesFile: resolveSecretFile({
        envKey: "GOOGLE_SERVICES_FILE_PROD",
        fallbackRelativePath: "./.secrets/google-services.prod.json",
      }),
      googleServiceInfoPlist: resolveSecretFile({
        envKey: "GOOGLE_SERVICE_INFO_PLIST_PROD",
        fallbackRelativePath: "./.secrets/GoogleService-Info.prod.plist",
      }),
    },
    development: {
      name: "Paseo Debug",
      packageId: "sh.paseo.debug",
      googleServicesFile: resolveSecretFile({
        envKey: "GOOGLE_SERVICES_FILE_DEBUG",
        fallbackRelativePath: "./.secrets/google-services.debug.json",
      }),
      googleServiceInfoPlist: resolveSecretFile({
        envKey: "GOOGLE_SERVICE_INFO_PLIST_DEBUG",
        fallbackRelativePath: "./.secrets/GoogleService-Info.debug.plist",
      }),
    },
    // FSH fork: our own Android and iOS builds, installable next to the store app
    // (fsh-android.yml, fsh-ios.yml).
    // Push goes through our own Expo project and Firebase (fsh-monorepo infra/paseo-push).
    // versionCode comes from CI (FSH_ANDROID_VERSION_CODE, a run counter): Google Play needs
    // it to grow with every upload, and it must stay above the earlier F-Droid-style builds.
    fsh: {
      name: "Paseo FSH",
      packageId: "house.fullstack.paseo",
      googleServicesFile: process.env.GOOGLE_SERVICES_FILE_FSH,
      easOwner: "fullstackhouse",
      easProjectId: "ac3aec7b-d94a-4dde-b810-1d6e63e16aea",
      versionCode: process.env.FSH_ANDROID_VERSION_CODE
        ? Number(process.env.FSH_ANDROID_VERSION_CODE)
        : undefined,
      // TestFlight rejects a build number it has already seen for the same version, so CI
      // passes a run counter here too (FSH_IOS_BUILD_NUMBER).
      iosBuildNumber: process.env.FSH_IOS_BUILD_NUMBER,
    },
  };

  return variants[appVariant] ?? variants.production;
}

// FSH fork: the fsh variant's version code comes from CI; other builds keep upstream's.
function resolveAndroidVersionCode(variant, appConfigVersion) {
  if (variant.versionCode != null) return { versionCode: variant.versionCode };
  const androidVersionCode = appConfigVersion.native?.androidVersionCode;
  return androidVersionCode != null ? { versionCode: androidVersionCode } : {};
}

// FSH fork: the fsh variant's iOS build number comes from CI; other builds keep upstream's.
function resolveIosBuildNumber(variant, appConfigVersion) {
  const buildNumber = variant.iosBuildNumber ?? appConfigVersion.native?.iosBuildNumber;
  return buildNumber ? { buildNumber } : {};
}

// FSH fork: the fsh variant pushes through its own Expo project.
function resolveEasProject(variant) {
  return {
    owner: variant.easOwner ?? "getpaseo",
    projectId: variant.easProjectId ?? "0e7f65ce-0367-46c8-a238-2b65963d235a",
  };
}

module.exports = ({ config } = {}) => {
  const appVariant = process.env.APP_VARIANT ?? "production";
  const isFdroidBuild = process.env.PASEO_FDROID_BUILD === "1";
  const isWatchdogBuild = process.env.PASEO_WATCHDOG_BUILD === "1";
  const isProfileBuild = process.env.PASEO_PROFILE_BUILD === "1";
  const isIosNightly = process.env.PASEO_IOS_NIGHTLY === "1";
  const isAndroidNightly = process.env.PASEO_ANDROID_NIGHTLY === "1";
  const isMobileNightly = isIosNightly || isAndroidNightly;

  const nightlyVersionInput = isMobileNightly
    ? (readTrimmedEnv("PASEO_NIGHTLY_VERSION") ?? config?.version ?? pkg.version)
    : (config?.version ?? pkg.version);
  const nightlyCommit = readTrimmedEnv("PASEO_NIGHTLY_COMMIT");

  const buildProfile = resolveBuildProfile(isFdroidBuild, appVariant);
  const variant = resolveVariant(appVariant, isAndroidNightly);
  const easProject = resolveEasProject(variant);
  const appConfigVersion = getAppConfigVersion(nightlyVersionInput, {
    iosNightly: isIosNightly,
    androidNightly: isAndroidNightly,
  });

  return {
    name: variant.name,
    slug: "voice-mobile",
    version: appConfigVersion.version,
    orientation: "default",
    icon: "./assets/images/icon.png",
    scheme: "paseo",
    userInterfaceStyle: "automatic",
    newArchEnabled: true,
    ios: {
      icon: "./assets/images/Paseo.icon",
      supportsTablet: true,
      infoPlist: {
        NSMicrophoneUsageDescription: "This app needs access to the microphone for voice commands.",
        ITSAppUsesNonExemptEncryption: false,
      },
      bundleIdentifier: variant.packageId,
      ...(variant.googleServiceInfoPlist
        ? { googleServicesFile: variant.googleServiceInfoPlist }
        : {}),
      ...resolveIosBuildNumber(variant, appConfigVersion),
    },
    android: {
      adaptiveIcon: {
        backgroundColor: "#000000",
        foregroundImage: "./assets/images/android-icon-foreground.png",
        monochromeImage: "./assets/images/android-icon-monochrome.png",
      },
      edgeToEdgeEnabled: true,
      predictiveBackGestureEnabled: false,
      softwareKeyboardLayoutMode: "resize",
      // Allow HTTP connections for local network hosts (required for release builds)
      usesCleartextTraffic: true,
      permissions: buildProfile.androidPermissions,
      package: variant.packageId,
      ...resolveAndroidVersionCode(variant, appConfigVersion),
      ...(variant.googleServicesFile ? { googleServicesFile: variant.googleServicesFile } : {}),
    },
    web: {
      output: "single",
      favicon: "./assets/images/favicon.png",
    },
    autolinking: {
      searchPaths: ["../../node_modules", "./node_modules"],
    },
    plugins: [
      "./modules/paseo-hardware-keyboard/app.plugin",
      "expo-router",
      withPasteInput,
      withAndroidScroll,
      withAndroidDisplayMetrics,
      withAndroidSavedState,
      withAndroidDisableViewPreallocation,
      withAndroidIgnoreBoldText,
      [withAndroidAsyncStorageSize, 64],
      ...buildProfile.cameraPlugins,
      ["expo-image-picker", { cameraPermission }],
      withAndroidOptionalCamera,
      [
        "expo-splash-screen",
        {
          image: "./assets/images/splash-icon.png",
          imageWidth: 200,
          resizeMode: "contain",
          backgroundColor: "#ffffff",
          dark: {
            backgroundColor: "#000000",
          },
        },
      ],
      withAndroidSplashWindowBackground,
      withAndroidTransparentNavigationBar,
      ...buildProfile.notificationPlugins,
      "expo-audio",
      [
        "expo-gradle-jvmargs",
        {
          xmx: "4096m",
          maxMetaspace: "1024m",
        },
      ],
      [
        "expo-build-properties",
        {
          ios: { enableSceneSupport: true },
          android: {
            minSdkVersion: 29,
            kotlinVersion: "2.1.20",
            enableMinifyInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
            // Allow HTTP connections for local network hosts in release builds
            usesCleartextTraffic: true,
          },
        },
      ],
      ...buildProfile.fdroidPlugins,
      ...(appVariant === "fsh" ? [withFshReleaseSigning] : []),
      ...(isProfileBuild || isWatchdogBuild ? [withAndroidProfileable] : []),
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
      autolinkingModuleResolution: true,
    },
    extra: {
      fdroidBuild: isFdroidBuild,
      profileBuild: isProfileBuild,
      watchdogBuild: isWatchdogBuild,
      ...(appConfigVersion.nightlyVersion
        ? { nightlyVersion: appConfigVersion.nightlyVersion }
        : {}),
      ...(nightlyCommit ? { nightlyCommit } : {}),
      diagnosticRevision: process.env.PASEO_DIAGNOSTIC_REVISION,
      diagnosticBuildTime: process.env.PASEO_DIAGNOSTIC_BUILD_TIME,
      router: {},
      eas: {
        projectId: easProject.projectId,
      },
    },
    owner: easProject.owner,
  };
};
