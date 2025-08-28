---
title: SfExport_PolicyHistory
created_at: Thu Aug 14 2025 09:03:22 GMT-0700 (Mountain Standard Time)
updated_at: 2025-08-28T15:13:47.356Z
---
```sql
create or alter view SfExport_PolicyHistory
as 

with Seeds as (
    select p.PolicyProspectGuid as StartingPolicyGuid
    from Policy.PolicyProspect p
    where p.PolicyProspectGuid in (select [Policy Guid] from SfExport_Opportunity_Policy)
),
Recur as (
    -- Step 1: previous of the starting policy
    select
        s.StartingPolicyGuid,
        prev.PolicyProspectGuid as PriorPolicyGuid,
        1 as depth
    from Seeds s
    join Policy.PolicyProspect curr
        on curr.PolicyProspectGuid = s.StartingPolicyGuid
    join Policy.PolicyProspect prev
        on curr.RenewalOfPolicyGuid = prev.PolicyProspectGuid

    union all

    -- Step 2..5: previous of the previous (walk the chain back)
    select
        r.StartingPolicyGuid,
        prev.PolicyProspectGuid,
        r.depth + 1
    from Recur r
    join Policy.PolicyProspect curr
        ON curr.PolicyProspectGuid = r.PriorPolicyGuid
    join Policy.PolicyProspect prev
        ON curr.RenewalOfPolicyGuid = prev.PolicyProspectGuid
    where r.depth < 5
),
PolicyChains as (
    select StartingPolicyGuid, PriorPolicyGuid, depth
    from Recur
)
select 
    PolicyChains.StartingPolicyGuid,
    Company.CompanyName                 as AgencyName,
    CarrierSubmission.UcpmPolicyNumber  as PolicyNumber,
    cast(PolicyProspect.EffectiveDateZoned as date)   as EffectiveDate,
    Carrier.CarrierName                 as CarrierName,
    Insured.Name                        as InsuredName,
    Company.CompanyGuid                 as AgencyGuid,
    Insured.InsuredGuid                 as InsuredGuid,
    Carrier.CarrierGuid                 as CarrierGuid
from PolicyChains
inner join Policy.PolicyProspect 
  on PolicyChains.PriorPolicyGuid = PolicyProspect.PolicyProspectGuid -- 1 join 226,257 rows  0:09
inner join Policy.Package 
  on PolicyProspect.PackageGuid = Package.PackageGuid -- 2 joins 226,257 rows 0:09
inner join Crm.InsuredAgentHistory
  on Package.InsuredAgentHistoryGuid = InsuredAgentHistory.InsuredAgentHistoryGuid -- 3 joins 226,257 rows in 0:09
inner join Crm.Insured
  on InsuredAgentHistory.InsuredGuid = Insured.InsuredGuid
inner join Crm.Agent
  on InsuredAgentHistory.AgentGuid = Agent.AgentGuid -- 5 joins 226,257 rows in 0:09
inner join Crm.Location
  on Agent.LocationGuid = Location.LocationGuid
inner join Crm.Company
  on Location.CompanyGuid = Company.CompanyGuid -- 7 joins 226,257 rows in 
inner join Cache.FinancialSummaryPolicy
  on PolicyProspect.PolicyProspectGuid = FinancialSummaryPolicy.PolicyGuid -- 8 joins (w/ cache) 226,250 rows in 0:11 (7 with IsDeleted = 1)
inner join Carrier.CarrierSubmission
  on FinancialSummaryPolicy.SelectedSubmissionGuid = CarrierSubmission.CarrierSubmissionGuid -- 9 joins (from cache) 226,250 rows in 0:11
inner join Carrier.Carrier
  on CarrierSubmission.CarrierGuid = Carrier.CarrierGuid -- 10 joins 226,250 rows in 0:11
where UcpmPolicyNumber != '' -- Filter off null and unavailable rows 225,779 rows (several '' records removed)

go
```