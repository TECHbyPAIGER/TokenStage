;; title: TokenStage Governance Contract
;; version: 1.0.0
;; summary: Multi-signature governance contract for TokenStage regulatory decisions
;; description: Handles proposals, voting, and governance for compliance policy updates

;; traits
;;

;; token definitions
;;

;; constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u200))
(define-constant err-not-member (err u201))
(define-constant err-already-voted (err u202))
(define-constant err-proposal-not-found (err u203))
(define-constant err-voting-ended (err u204))
(define-constant err-proposal-not-passed (err u205))
(define-constant err-already-executed (err u206))

;; Proposal duration in blocks (approximately 1 week = 1008 blocks)
(define-constant proposal-duration u1008)

;; Minimum votes required for a proposal to pass (simple majority)
(define-constant min-votes-required u3)

;; data vars
(define-data-var proposal-nonce uint u0)
(define-data-var total-members uint u0)

;; data maps
;; Track governance members
(define-map governance-members principal bool)

;; Track proposals
(define-map proposals uint
    {
        proposer: principal,
        title: (string-ascii 100),
        description: (string-ascii 500),
        start-height: uint,
        end-height: uint,
        yes-votes: uint,
        no-votes: uint,
        executed: bool
    })

;; Track individual votes
(define-map proposal-votes {proposal-id: uint, voter: principal} 
    {
        vote: bool,
        vote-height: uint
    })

;; Read-only functions
(define-read-only (get-proposal (proposal-id uint))
    (map-get? proposals proposal-id))

(define-read-only (get-proposal-vote (proposal-id uint) (voter principal))
    (map-get? proposal-votes {proposal-id: proposal-id, voter: voter}))

(define-read-only (is-governance-member (member principal))
    (default-to false (map-get? governance-members member)))

(define-read-only (get-total-members)
    (var-get total-members))

(define-read-only (get-current-proposal-id)
    (var-get proposal-nonce))

(define-read-only (is-proposal-passed (proposal-id uint))
    (match (map-get? proposals proposal-id)
        proposal-data 
            (and 
                (>= stacks-block-height (get end-height proposal-data))
                (> (get yes-votes proposal-data) (get no-votes proposal-data))
                (>= (get yes-votes proposal-data) min-votes-required))
        false))

;; Private functions
(define-private (is-owner)
    (is-eq tx-sender contract-owner))

;; Public functions

;; Add governance member (only owner initially, later through governance)
(define-public (add-governance-member (new-member principal))
    (begin
        (asserts! (is-owner) err-owner-only)
        (map-set governance-members new-member true)
        (var-set total-members (+ (var-get total-members) u1))
        (ok true)))

;; Remove governance member (only through governance)
(define-public (remove-governance-member (member principal))
    (begin
        (asserts! (is-owner) err-owner-only)
        (map-delete governance-members member)
        (var-set total-members (- (var-get total-members) u1))
        (ok true)))

;; Submit a new governance proposal
(define-public (submit-proposal (title (string-ascii 100)) (description (string-ascii 500)))
    (let 
        (
            (proposal-id (+ (var-get proposal-nonce) u1))
        )
        (asserts! (is-governance-member tx-sender) err-not-member)
        
        (map-set proposals proposal-id {
            proposer: tx-sender,
            title: title,
            description: description,
            start-height: stacks-block-height,
            end-height: (+ stacks-block-height proposal-duration),
            yes-votes: u0,
            no-votes: u0,
            executed: false
        })
        
        (var-set proposal-nonce proposal-id)
        (ok proposal-id)))

;; Vote on a proposal
(define-public (vote-on-proposal (proposal-id uint) (vote-yes bool))
    (let 
        (
            (proposal (unwrap! (map-get? proposals proposal-id) err-proposal-not-found))
        )
        (asserts! (is-governance-member tx-sender) err-not-member)
        (asserts! (< stacks-block-height (get end-height proposal)) err-voting-ended)
        (asserts! (is-none (map-get? proposal-votes {proposal-id: proposal-id, voter: tx-sender})) err-already-voted)
        
        ;; Record the vote
        (map-set proposal-votes {proposal-id: proposal-id, voter: tx-sender} {
            vote: vote-yes,
            vote-height: stacks-block-height
        })
        
        ;; Update vote counts
        (if vote-yes
            (map-set proposals proposal-id 
                (merge proposal {yes-votes: (+ (get yes-votes proposal) u1)}))
            (map-set proposals proposal-id 
                (merge proposal {no-votes: (+ (get no-votes proposal) u1)})))
        
        (ok true)))

;; Execute a passed proposal (for demonstration, just marks as executed)
(define-public (execute-proposal (proposal-id uint))
    (let 
        (
            (proposal (unwrap! (map-get? proposals proposal-id) err-proposal-not-found))
        )
        (asserts! (is-governance-member tx-sender) err-not-member)
        (asserts! (is-proposal-passed proposal-id) err-proposal-not-passed)
        (asserts! (not (get executed proposal)) err-already-executed)
        
        ;; Mark proposal as executed
        (map-set proposals proposal-id 
            (merge proposal {executed: true}))
        
        (ok true)))

