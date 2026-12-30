import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const isWindows = process.platform === "win32";
const isWslUncPath = projectRoot.startsWith("\\\\wsl$\\");

function resolveDistDir() {
  // 本地验证构建可用 NEXT_DIST_DIR 指到独立目录,避免覆写正在跑的 dev server 的 .next
  if (process.env.NEXT_DIST_DIR) {
    return process.env.NEXT_DIST_DIR;
  }
  if (!isWindows || !isWslUncPath) {
    return ".next";
  }

  const safeProjectName = path.basename(projectRoot).replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(os.tmpdir(), `next-dist-${safeProjectName}`);
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  typedRoutes: true,
  experimental: {
    // 限制构建期并发,避免部署机器上 next build 因并行 worker 过多被 OOM 杀掉(SIGKILL/137)
    cpus: 1,
    staticGenerationMaxConcurrency: 1,
    // 关闭 webpack 构建 worker,让编译保持在单进程内完成,降低构建期峰值内存
    webpackBuildWorker: false,
  },
  outputFileTracingRoot: projectRoot,
  distDir: resolveDistDir(),
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    // 历史注释里的 TS 错误均已修复（2026-10 全仓 tsc --noEmit 零错误），构建期类型检查重新打开，
    // 防止类型回归悄悄溜进 main。若个别文件需要豁免，用 // @ts-expect-error 精确标注，不要整体关闭。
    ignoreBuildErrors: false,
  },
  outputFileTracingIncludes: {
    "/api/**": ["./data/**"],
  },
  // 这些大体积静态资源(89MB glTF 模型、56MB 字体)无需进入构建 trace 图
  outputFileTracingExcludes: {
    "*": ["./public/models/**", "./public/fonts/**"],
  },
  webpack: (config, { isServer, webpack }) => {
    if (!isServer) {
      // @gltf-transform/core 的 dist 引用 node:fs / node:path(带 node: 前缀),
      // 它的 browser 字段只映射了裸 fs/path,webpack 对 node: 前缀报 UnhandledSchemeError。
      // 客户端包里剥掉前缀,再用 fallback 置空(浏览器路径实际只用 WebIO,不会真调 fs)。
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(/^node:/, (resource) => {
          resource.request = resource.request.replace(/^node:/, "");
        }),
      );
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        module: false,
      };
    }
    return config;
  },
};

export default nextConfig;
