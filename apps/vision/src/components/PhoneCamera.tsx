import { CameraView, useCameraPermissions } from "expo-camera";
import { forwardRef, useImperativeHandle, useRef } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Btn, C } from "../theme";

export interface CaptureHandle {
  /** Returns a local file URI of a JPEG frame, or null if not ready. */
  capture: () => Promise<string | null>;
}

export const PhoneCamera = forwardRef<CaptureHandle, { active: boolean }>(function PhoneCamera(
  { active },
  ref
) {
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const ready = useRef(false);

  useImperativeHandle(
    ref,
    () => ({
      capture: async () => {
        if (!camera.current || !ready.current) return null;
        const pic = await camera.current.takePictureAsync({
          quality: 0.6,
          skipProcessing: true,
          shutterSound: false,
        });
        return pic?.uri ?? null;
      },
    }),
    []
  );

  if (!permission) return <View style={StyleSheet.absoluteFill} />;

  if (!permission.granted) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Text style={styles.title}>Necesito acceso a la cámara</Text>
        <Text style={styles.hint}>Para leer matrículas y texto con la cámara del móvil.</Text>
        <Btn label="Permitir cámara" icon="camera" variant="primary" onPress={requestPermission} />
      </View>
    );
  }

  return (
    <CameraView
      ref={camera}
      style={StyleSheet.absoluteFill}
      facing="back"
      active={active}
      animateShutter={false}
      onCameraReady={() => {
        ready.current = true;
      }}
    />
  );
});

const styles = StyleSheet.create({
  center: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 24,
    backgroundColor: C.panel2,
  },
  title: { color: C.ink, fontSize: 17, fontWeight: "700" },
  hint: { color: C.muted, textAlign: "center", marginBottom: 6 },
});
