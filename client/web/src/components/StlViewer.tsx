import { useEffect, useRef, useState } from "react";

import { cn } from "@/shared/lib/utils";

interface StlViewerProps {
  /** The STL's bytes. */
  data: ArrayBuffer;
  label: string;
  className?: string;
  /**
   * The first frame as a PNG, before anyone turns the model: the picture on
   * the print's card, so cards never load the model itself.
   */
  onPicture?: (png: Blob) => void;
}

/**
 * Spins an STL so a team can see they picked the right file and the desk can
 * check it without opening a slicer. three.js loads on first use, so pages
 * that never show a model don't pay for it.
 */
export function StlViewer({
  data,
  label,
  className,
  onPicture,
}: StlViewerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // Read when the picture is ready, so a new callback doesn't rebuild the scene.
  const onPictureRef = useRef(onPicture);
  useEffect(() => {
    onPictureRef.current = onPicture;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setFailed(false);
    let disposed = false;
    let cleanup = () => {};

    void Promise.all([
      import("three"),
      import("three/addons/loaders/STLLoader.js"),
      import("three/addons/controls/OrbitControls.js"),
    ])
      .then(([THREE, { STLLoader }, { OrbitControls }]) => {
        if (disposed) return;
        const renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
        });
        const geometry = new STLLoader().parse(data);
        geometry.center();
        geometry.computeBoundingSphere();
        const radius = geometry.boundingSphere?.radius || 1;
        const material = new THREE.MeshStandardMaterial({
          color: 0xb9e9f5,
          roughness: 0.55,
          metalness: 0.05,
        });
        const mesh = new THREE.Mesh(geometry, material);
        // STLs are Z-up; three.js is Y-up.
        mesh.rotation.x = -Math.PI / 2;

        const scene = new THREE.Scene();
        scene.add(mesh);
        scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2));
        const key = new THREE.DirectionalLight(0xffffff, 1.6);
        key.position.set(1, 2, 1.5);
        scene.add(key);

        const camera = new THREE.PerspectiveCamera(
          40,
          1,
          radius / 100,
          radius * 100,
        );
        camera.position.set(radius * 1.6, radius * 1.1, radius * 2.2);
        camera.lookAt(0, 0, 0);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        const resize = () => {
          const { clientWidth: w, clientHeight: h } = el;
          renderer.setSize(w, h);
          camera.aspect = w / Math.max(h, 1);
          camera.updateProjectionMatrix();
        };
        resize();

        if (onPictureRef.current) {
          renderer.render(scene, camera);
          // toBlob copies the canvas now, in the same task as the render,
          // before the buffer clears; only the encoding happens later.
          renderer.domElement.toBlob((png) => {
            if (png && !disposed) onPictureRef.current?.(png);
          }, "image/png");
        }

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.autoRotate = !window.matchMedia(
          "(prefers-reduced-motion: reduce)",
        ).matches;
        controls.autoRotateSpeed = 1.5;
        // Grabbing the model stops the turntable, so it stays where it's put.
        controls.addEventListener("start", () => {
          controls.autoRotate = false;
        });

        el.appendChild(renderer.domElement);
        const observer = new ResizeObserver(resize);
        observer.observe(el);
        renderer.setAnimationLoop(() => {
          controls.update();
          renderer.render(scene, camera);
        });

        cleanup = () => {
          renderer.setAnimationLoop(null);
          observer.disconnect();
          controls.dispose();
          geometry.dispose();
          material.dispose();
          renderer.dispose();
          // dispose() keeps the GL context; browsers cap live contexts
          // (16 in Chrome), and the desk opens a viewer per print clicked.
          renderer.forceContextLoss();
          renderer.domElement.remove();
        };
      })
      // No WebGL, or a file three.js can't read: the size still shows.
      .catch(() => {
        if (!disposed) setFailed(true);
      });

    return () => {
      disposed = true;
      cleanup();
    };
  }, [data]);

  return (
    <div
      ref={ref}
      role="img"
      aria-label={`3D preview of ${label}`}
      className={cn(
        "relative overflow-hidden rounded-xl border bg-muted/40 [&>canvas]:block [&>canvas]:touch-none",
        className,
      )}
    >
      {failed && (
        <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm font-light text-muted-foreground">
          The 3D preview isn&apos;t available in this browser.
        </p>
      )}
    </div>
  );
}
