import { FhevmType } from "@fhevm/hardhat-plugin";
import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

task("task:address", "Prints the BlindRoll address").setAction(async function (_taskArguments: TaskArguments, hre) {
  const { deployments } = hre;

  const blindRoll = await deployments.get("BlindRoll");

  console.log("BlindRoll address is " + blindRoll.address);
});

task("task:decrypt-balance", "Decrypt the encrypted balance for a player")
  .addOptionalParam("contract", "BlindRoll contract address")
  .addOptionalParam("player", "Player address to decrypt")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { deployments, ethers, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const blindRollDeployment = taskArguments.contract
      ? { address: taskArguments.contract }
      : await deployments.get("BlindRoll");

    const signers = await ethers.getSigners();
    const playerAddress = (taskArguments.player as string | undefined) ?? signers[0].address;
    const signerForPlayer =
      signers.find((signer) => signer.address.toLowerCase() === playerAddress.toLowerCase()) ?? signers[0];

    const contract = await ethers.getContractAt("BlindRoll", blindRollDeployment.address);
    const encryptedBalance = await contract.getEncryptedBalance(playerAddress);

    const clearBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encryptedBalance,
      blindRollDeployment.address,
      signerForPlayer,
    );

    console.log(`BlindRoll: ${blindRollDeployment.address}`);
    console.log(`Player:    ${playerAddress}`);
    console.log(`Balance:   ${clearBalance.toString()} points`);
  });

task("task:roll", "Roll a blind dice for the caller")
  .addOptionalParam("contract", "BlindRoll contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { deployments, ethers, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const blindRollDeployment = taskArguments.contract
      ? { address: taskArguments.contract }
      : await deployments.get("BlindRoll");

    const [caller] = await ethers.getSigners();
    const contract = await ethers.getContractAt("BlindRoll", blindRollDeployment.address);

    const tx = await contract.connect(caller).startRound();
    console.log(`Rolling dice... tx=${tx.hash}`);
    await tx.wait();

    const state = await contract.getRoundState(caller.address);
    const diceHandle = state[0];
    const diceValue = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      diceHandle,
      blindRollDeployment.address,
      caller,
    );

    console.log(`BlindRoll: ${blindRollDeployment.address}`);
    console.log(`Caller:    ${caller.address}`);
    console.log(`Dice:      ${diceValue}`);
    console.log(`Awaiting guess: ${state[3]}`);
  });

task("task:guess", "Submit an encrypted guess (big/small) for the current round")
  .addParam("guess", "big | small", undefined, undefined, true)
  .addOptionalParam("contract", "BlindRoll contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { deployments, ethers, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const blindRollDeployment = taskArguments.contract
      ? { address: taskArguments.contract }
      : await deployments.get("BlindRoll");

    const guessParam = (taskArguments.guess as string | undefined)?.toLowerCase();
    if (guessParam !== "big" && guessParam !== "small" && guessParam !== "true" && guessParam !== "false") {
      throw new Error("guess must be one of: big, small, true, false");
    }
    const isBig = guessParam === "big" || guessParam === "true";

    const [caller] = await ethers.getSigners();
    const contract = await ethers.getContractAt("BlindRoll", blindRollDeployment.address);

    const encryptedGuess = await fhevm
      .createEncryptedInput(blindRollDeployment.address, caller.address)
      .addBool(isBig)
      .encrypt();

    const tx = await contract
      .connect(caller)
      .submitGuess(encryptedGuess.handles[0], encryptedGuess.inputProof);

    console.log(`Submitting guess (${isBig ? "big" : "small"})... tx=${tx.hash}`);
    await tx.wait();

    const state = await contract.getRoundState(caller.address);
    const diceValue = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      state[0],
      blindRollDeployment.address,
      caller,
    );
    const winValue = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      state[2],
      blindRollDeployment.address,
      caller,
    );
    const balance = await contract.getEncryptedBalance(caller.address);
    const clearBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      balance,
      blindRollDeployment.address,
      caller,
    );

    console.log(`BlindRoll: ${blindRollDeployment.address}`);
    console.log(`Caller:    ${caller.address}`);
    console.log(`Dice:      ${diceValue}`);
    console.log(`Win flag:  ${winValue}`);
    console.log(`Balance:   ${clearBalance.toString()} points`);
  });
