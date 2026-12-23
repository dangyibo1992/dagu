仅操作本工作树。遵循 AGENTS.md。禁止修改许可或绕过授权、访问真实服务/密钥、部署或下单，不修改生成文件或依赖。英文代码及文档。新增离线测试，使用 gofmt。只实现任务要求，保持简洁。
Only edit cmd/dagpublish/, docs/automation/git-publish.md
Acceptance: test -s docs/automation/git-publish.md && env GOPATH=/root/go GOCACHE=/root/.cache/go-build go test -p 2 ./cmd/dagpublish
