import "dotenv/config";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { parseEnvironment } from "../src/config/env.ts";
import {
  readControllerReference,
  verifyControllerReference,
} from "../src/gateways/privy-controller-proof.ts";

// Fixed local file, ignored by git; never replace an existing reference automatically.
const directory = new URL("../.secrets/", import.meta.url);
const referenceFile = new URL("privy-proof-controller.json", directory);
try {
  const { values } = parseArgs({
    options: { wallet: { type: "string" }, mode: { type: "string" } },
  });
  if (!values.wallet || !["record", "check"].includes(values.mode)) throw new Error();
  // Read the reference first: check cannot establish a baseline after a change.
  const expected =
    values.mode === "check" ? JSON.parse(await readFile(referenceFile, "utf8")) : undefined;
  const current = await readControllerReference(parseEnvironment(process.env), values.wallet);
  if (values.mode === "record") {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(referenceFile, JSON.stringify(current, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    console.log(
      JSON.stringify({ referenceRecorded: true, ...verifyControllerReference(current, current) }),
    );
  } else {
    console.log(JSON.stringify(verifyControllerReference(expected, current)));
  }
} catch {
  process.stderr.write(
    "Verificação não concluída. Confira --wallet, --mode record|check, referência local e delegação NONE. Uma referência existente nunca é sobrescrita. Não crie outra conta para recuperar a carteira. Nenhuma alteração remota ou pagamento foi realizado.\n",
  );
  process.exitCode = 1;
}
