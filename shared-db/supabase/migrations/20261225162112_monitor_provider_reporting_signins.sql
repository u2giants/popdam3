-- #7464: Activate the two pre-existing roles for the trusted Monitor server.
-- derived-from: 20261225160811, 20261225160911
-- The fixed-version atomic executor supplies both SCRAM verifiers in this
-- transaction and refuses missing, previously configured or non-dormant roles.

ALTER ROLE monitor_ai_routing_runtime LOGIN;
ALTER ROLE ai_devops_provider_reporter LOGIN;
