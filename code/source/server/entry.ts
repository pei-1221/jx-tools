export {}
// Opt-in only: never fall back to provisioning when normal configuration is invalid.
if (process.env.JX_PROVISIONING === '1') {
  const { createProvisioningServer } = await import('./provisioning.ts')
  const port = Number(process.env.JX_PORT ?? process.env.PORT ?? 8787)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('监听端口无效')
  const server = createProvisioningServer()
  server.listen(port, '0.0.0.0', /* 记录预备模式已监听，此时业务服务仍未初始化。 */ () => console.log('预览基础设施已启动，业务尚未初始化'))
  process.on('SIGTERM', /* 收到终止信号时关闭预备模式监听。 */ () => server.close())
} else if (process.env.JX_PROVISIONING && process.env.JX_PROVISIONING !== '0') {
  throw new Error('JX_PROVISIONING 只能为 0 或 1')
} else {
  await import('./start.ts')
}
