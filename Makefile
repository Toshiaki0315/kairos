# Shortcuts for developing and packaging KaiRos. Run from the repository root.
#   make dev  - start Vite and Electron in development mode
#   make app  - build the ad-hoc signed app: app/release/mac-arm64/KaiRos.app
#   make dmg  - package that app into a disk image: app/release/KaiRos-<version>-arm64.dmg
#   make e2e  - build the app and run the end-to-end tests against the running ROS 2 stack
#   make lint - check the app's TypeScript and React code with ESLint

APP_DIR := app
NODE_MODULES := $(APP_DIR)/node_modules/.package-lock.json

.DEFAULT_GOAL := help
.PHONY: help dev app dmg e2e lint

help:
	@echo "make dev   Start KaiRos in development mode (Vite + Electron, reloads on change)"
	@echo "make app   Build the ad-hoc signed app: $(APP_DIR)/release/mac-arm64/KaiRos.app"
	@echo "make dmg   Build the app and package it as $(APP_DIR)/release/KaiRos-<version>-arm64.dmg"
	@echo "make e2e   Run the end-to-end tests (needs the ROS 2 stack: docker compose -f docker/docker-compose.yml up -d --build)"
	@echo "make lint  Check the app's code with ESLint (React hook rules included)"

# Install dependencies when they are missing or package-lock.json changed.
$(NODE_MODULES): $(APP_DIR)/package-lock.json
	cd $(APP_DIR) && npm ci

dev: $(NODE_MODULES)
	cd $(APP_DIR) && npm run dev

app: $(NODE_MODULES)
	cd $(APP_DIR) && npm run build:mac

dmg: app
	cd $(APP_DIR) && npm run dist:dmg

e2e: $(NODE_MODULES)
	cd $(APP_DIR) && npm run build && npm run test:e2e

lint: $(NODE_MODULES)
	cd $(APP_DIR) && npm run lint
