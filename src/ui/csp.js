import { config } from "zod/v4/core";

// Configure validation before the MCP SDK initializes its schemas in the iframe.
config({ jitless: true });
