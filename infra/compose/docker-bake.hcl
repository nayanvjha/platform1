# The three service images, built together by `docker buildx bake` (parallel on one builder).
# Used by .github/workflows/images.yml (18 Dec 2026); the same Dockerfiles Railway builds.
group "default" {
  targets = ["api", "worker", "web"]
}

target "api" {
  context    = "."
  dockerfile = "infra/compose/Dockerfile.node"
  args       = { APP = "api" }
  tags       = ["tatva-api:ci"]
}

target "worker" {
  context    = "."
  dockerfile = "infra/compose/Dockerfile.node"
  args       = { APP = "worker" }
  tags       = ["tatva-worker:ci"]
}

target "web" {
  context    = "."
  dockerfile = "infra/compose/Dockerfile.web"
  tags       = ["tatva-web:ci"]
}
