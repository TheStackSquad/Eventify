# audit/suites/evt/suite.psd1
@{
    Id            = 'EVT'
    Title         = 'Events and tickets lifecycle'
    Tags          = @('events', 'money')
    Modes         = @('rig')
    Orchestrator  = 'suites\evt\orchestrate-evt.ps1'
    NeedsStub     = $false
    NeedsTunnel   = $false
    CheckPrefix   = 'EVT'
    FixturePrefix = 'AUDIT-EVT'
    Requires      = 16
    Order         = 30
    Destructive   = $false
    # Milestone gating: a check tagged for a LATER milestone reports what it saw as INFO ("planned") instead of FAIL.
    # Raise this value (M1, M2, ...) when that milestone is being delivered; its checks then become hard gates.
    Milestone     = 'M1'
    Owner         = 'Coordinator'
}
