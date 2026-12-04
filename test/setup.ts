import { devNull } from "node:os";
import { generatePrivateKey } from "viem/accounts";

process.env.DOTENV_CONFIG_PATH = devNull;
process.env.DOTENV_CONFIG_QUIET = "true";
process.env.AGENT_PRIVATE_KEY = generatePrivateKey();
process.env.CELO_ATTRIBUTION_TAG = "celo_37620e33107f";
process.env.CELO_RPC_URL = process.env.TEST_CELO_RPC_URL ?? "https://forno.celo.org";
process.env.POCKETBASE_URL = "http://127.0.0.1:1";
process.env.POCKETBASE_ADMIN_EMAIL = "";
process.env.POCKETBASE_ADMIN_PASSWORD = "";
process.env.TEXTILE_API_URL = "http://127.0.0.1:1";
process.env.TEXTILE_API_KEY = "";
process.env.MAX_PAYOUT_USDT = "100";
process.env.MAX_DAILY_USDT = "300";
process.env.FREELANCER_ALLOWLIST = "";
