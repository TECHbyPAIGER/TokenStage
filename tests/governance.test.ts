
import { describe, expect, it, beforeEach } from "vitest";
import { Cl } from "@stacks/transactions";

const accounts = simnet.getAccounts();
const deployer = accounts.get("deployer")!;
const member1 = accounts.get("wallet_1")!;
const member2 = accounts.get("wallet_2")!;
const member3 = accounts.get("wallet_3")!;
const nonMember = accounts.get("wallet_4")!;

describe("TokenStage Governance", () => {
  beforeEach(() => {
    // Setup governance members
    simnet.callPublicFn(
      "governance",
      "add-governance-member",
      [Cl.principal(member1)],
      deployer
    );
    
    simnet.callPublicFn(
      "governance",
      "add-governance-member",
      [Cl.principal(member2)],
      deployer
    );
    
    simnet.callPublicFn(
      "governance",
      "add-governance-member",
      [Cl.principal(member3)],
      deployer
    );
  });

  describe("Member Management", () => {
    it("should allow owner to add governance members", () => {
      const { result } = simnet.callPublicFn(
        "governance",
        "add-governance-member",
        [Cl.principal(nonMember)],
        deployer
      );
      
      expect(result).toBeOk(Cl.bool(true));
      
      // Verify membership
      const isMember = simnet.callReadOnlyFn(
        "governance",
        "is-governance-member",
        [Cl.principal(nonMember)],
        deployer
      );
      
      expect(isMember.result).toBeBool(true);
    });

    it("should track total members correctly", () => {
      const totalMembers = simnet.callReadOnlyFn(
        "governance",
        "get-total-members",
        [],
        deployer
      );
      
      expect(totalMembers.result).toBeUint(3); // 3 members added in beforeEach
    });

    it("should allow owner to remove governance members", () => {
      const { result } = simnet.callPublicFn(
        "governance",
        "remove-governance-member",
        [Cl.principal(member3)],
        deployer
      );
      
      expect(result).toBeOk(Cl.bool(true));
      
      // Verify member was removed
      const isMember = simnet.callReadOnlyFn(
        "governance",
        "is-governance-member",
        [Cl.principal(member3)],
        deployer
      );
      
      expect(isMember.result).toBeBool(false);
    });
  });

  describe("Proposal Submission", () => {
    it("should allow governance members to submit proposals", () => {
      const { result } = simnet.callPublicFn(
        "governance",
        "submit-proposal",
        [
          Cl.stringAscii("Update compliance parameters"),
          Cl.stringAscii("Proposal to update minimum compliance score from 70 to 75")
        ],
        member1
      );
      
      expect(result).toBeOk(Cl.uint(1)); // First proposal gets ID 1
      
      // Verify proposal was created
      const proposal = simnet.callReadOnlyFn(
        "governance",
        "get-proposal",
        [Cl.uint(1)],
        deployer
      );
      
      expect(proposal.result).toBeSome();
    });

    it("should prevent non-members from submitting proposals", () => {
      const { result } = simnet.callPublicFn(
        "governance",
        "submit-proposal",
        [
          Cl.stringAscii("Malicious proposal"),
          Cl.stringAscii("This should not be allowed")
        ],
        nonMember
      );
      
      expect(result).toBeErr(Cl.uint(201)); // err-not-member
    });

    it("should increment proposal IDs correctly", () => {
      // Submit first proposal
      simnet.callPublicFn(
        "governance",
        "submit-proposal",
        [
          Cl.stringAscii("First proposal"),
          Cl.stringAscii("First proposal description")
        ],
        member1
      );
      
      // Submit second proposal
      const { result } = simnet.callPublicFn(
        "governance",
        "submit-proposal",
        [
          Cl.stringAscii("Second proposal"),
          Cl.stringAscii("Second proposal description")
        ],
        member2
      );
      
      expect(result).toBeOk(Cl.uint(2)); // Second proposal gets ID 2
    });
  });

  describe("Voting", () => {
    beforeEach(() => {
      // Submit a proposal for voting tests
      simnet.callPublicFn(
        "governance",
        "submit-proposal",
        [
          Cl.stringAscii("Test proposal"),
          Cl.stringAscii("Test proposal for voting")
        ],
        member1
      );
    });

    it("should allow governance members to vote", () => {
      const { result } = simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(true)], // Vote yes on proposal 1
        member2
      );
      
      expect(result).toBeOk(Cl.bool(true));
      
      // Verify vote was recorded
      const vote = simnet.callReadOnlyFn(
        "governance",
        "get-proposal-vote",
        [Cl.uint(1), Cl.principal(member2)],
        deployer
      );
      
      expect(vote.result).toBeSome();
    });

    it("should update vote counts correctly", () => {
      // Vote yes
      simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(true)],
        member1
      );
      
      // Vote no
      simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(false)],
        member2
      );
      
      // Vote yes
      simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(true)],
        member3
      );
      
      // Check proposal vote counts
      const proposal = simnet.callReadOnlyFn(
        "governance",
        "get-proposal",
        [Cl.uint(1)],
        deployer
      );
      
      const proposalData = proposal.result.expectSome().expectTuple();
      expect(proposalData["yes-votes"]).toBeUint(2);
      expect(proposalData["no-votes"]).toBeUint(1);
    });

    it("should prevent double voting", () => {
      // First vote should succeed
      simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(true)],
        member1
      );
      
      // Second vote should fail
      const { result } = simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(false)],
        member1
      );
      
      expect(result).toBeErr(Cl.uint(202)); // err-already-voted
    });

    it("should prevent non-members from voting", () => {
      const { result } = simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(true)],
        nonMember
      );
      
      expect(result).toBeErr(Cl.uint(201)); // err-not-member
    });
  });

  describe("Proposal Execution", () => {
    beforeEach(() => {
      // Submit and pass a proposal
      simnet.callPublicFn(
        "governance",
        "submit-proposal",
        [
          Cl.stringAscii("Executable proposal"),
          Cl.stringAscii("This proposal should pass")
        ],
        member1
      );
      
      // Vote to pass the proposal
      simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(true)],
        member1
      );
      
      simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(true)],
        member2
      );
      
      simnet.callPublicFn(
        "governance",
        "vote-on-proposal",
        [Cl.uint(1), Cl.bool(true)],
        member3
      );
      
      // Advance blocks to end voting period
      simnet.mineEmptyBlocks(1010); // More than proposal-duration (1008)
    });

    it("should correctly identify passed proposals", () => {
      const isPassed = simnet.callReadOnlyFn(
        "governance",
        "is-proposal-passed",
        [Cl.uint(1)],
        deployer
      );
      
      expect(isPassed.result).toBeBool(true);
    });

    it("should allow execution of passed proposals", () => {
      const { result } = simnet.callPublicFn(
        "governance",
        "execute-proposal",
        [Cl.uint(1)],
        member1
      );
      
      expect(result).toBeOk(Cl.bool(true));
      
      // Verify proposal is marked as executed
      const proposal = simnet.callReadOnlyFn(
        "governance",
        "get-proposal",
        [Cl.uint(1)],
        deployer
      );
      
      const proposalData = proposal.result.expectSome().expectTuple();
      expect(proposalData["executed"]).toBeBool(true);
    });

    it("should prevent double execution", () => {
      // First execution should succeed
      simnet.callPublicFn(
        "governance",
        "execute-proposal",
        [Cl.uint(1)],
        member1
      );
      
      // Second execution should fail
      const { result } = simnet.callPublicFn(
        "governance",
        "execute-proposal",
        [Cl.uint(1)],
        member1
      );
      
      expect(result).toBeErr(Cl.uint(206)); // err-already-executed
    });
  });
});
