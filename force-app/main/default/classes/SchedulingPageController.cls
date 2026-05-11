/**
 * ――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――
 * Class Name      : SchedulingPageController
 * Author          : <YourName>
 * Created Date    : Apr 17, 2026
 * Last Modified By: <YourName>
 * Last Modified On: Apr 17, 2026
 * Description     : This class implements for......
 *  
 * Change History  :
 *  Date          │   Author     │   Change
 * ――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――
 *  Apr 17, 2026  │ <YourName>   │ Initial version
 * ――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――――
 */

public class SchedulingPageController {



    /* ─────────────────────────────────────────────────────────────
     * TICKETS
     * ───────────────────────────────────────────────────────────── */

    /**
     * Returns Active (non-Complete) tickets for a date range.
     * @param startDate  Start of range (inclusive)
     * @param endDate    End of range (inclusive)
     */
    @AuraEnabled
    public static List<FX5__Ticket__c> getActiveTickets(Date startDate, Date endDate) {
        return [
            SELECT  Id,
                    Name,
                    FX5__Job__c,
                    FX5__Job__r.Name,
                    FX5__Ticket_Date__c,
                    Route_Info__c,
                    Route_Info__r.Name,
                    Assigned_To__c,
                    Assigned_To__r.Name,
                    FX5__Status__r.Name
                    
            FROM    FX5__Ticket__c
            WHERE   FX5__Status__r.Name = 'In Progress'
             
            ORDER BY FX5__Ticket_Date__c ASC, Name ASC
        ];
    }

    /**
     * Returns scheduled tickets (already assigned to a route).
     * @param startDate  Start of range (inclusive)
     * @param endDate    End of range (inclusive)
     */
    @AuraEnabled
    public static List<FX5__Ticket__c> getScheduledTickets(Date startDate, Date endDate) {
        return [
            SELECT  Id,
                    Name,
                    FX5__Job__c,
                    FX5__Job__r.Name,
                    FX5__Ticket_Date__c,
                    Route_Info__c,
                    Route_Info__r.Name,
                    Assigned_To__c,
                    Assigned_To__r.Name,
                    FX5__Status__c,
                    FX5__Status__r.Name
            FROM    FX5__Ticket__c
            WHERE   Route_Info__c != null
              AND   FX5__Status__r.Name = 'In Progress'
              AND   FX5__Ticket_Date__c >= :startDate
              AND   FX5__Ticket_Date__c <= :endDate
            ORDER BY FX5__Ticket_Date__c ASC, Route_Info__r.Name ASC
        ];
    }

    /* ─────────────────────────────────────────────────────────────
     * ROUTES
     * ───────────────────────────────────────────────────────────── */

    /**
     * Returns all active WM Routes.
     */
    @AuraEnabled
    public static List<Route_Info__c> getRoutes() {
        return [ 
            SELECT  Id,
                    Name,
                    Route_Info__c,
                    Day_of_Week__c,
                    Description__c,
                    Assigned_Driver__c,
                    Assigned_Driver__r.Name
            FROM    Route_Info__c
            
        ];
    }

    /* ─────────────────────────────────────────────────────────────
     * DRIVERS  (Contact)
     * ───────────────────────────────────────────────────────────── */

    /**
     * Returns Contacts that qualify as available drivers.
     */
    @AuraEnabled
    public static List<Contact> getAvailableDrivers() {
        return [
            SELECT  Id,
                    Name,
                    Title,
                    Phone,
                    FX5__Available_for_Field_Work__c,
                    FX5__Office__c
            FROM    Contact
            WHERE   FX5__Available_for_Field_Work__c = true
              AND   FX5__Office__r.Name = 'WM Liquid Waste Management - GMA'
            ORDER BY Name ASC
        ];
    }

    /* ─────────────────────────────────────────────────────────────
     * SCHEDULE TICKET  (assign route + driver + date)
     * ───────────────────────────────────────────────────────────── */

    /**
     * Schedules a ticket by updating its Route, Driver, and Date.
     *
     * @param ticketId    FX5__Ticket__c Id
     * @param routeId     Route_Info__c Id
     * @param driverId    Contact Id (optional)
     * @param ticketDate  New ticket date (may change when moved between day-of-week routes)
     */
    @AuraEnabled
    public static FX5__Ticket__c scheduleTicket(
            Id ticketId,
            Id routeId,
            Id driverId,
            Date ticketDate) {
        
        try {
            // Validate required parameters
            if (ticketId == null) {
                throw new AuraHandledException('Ticket ID is required.');
            }
            if (routeId == null) {
                throw new AuraHandledException('Route ID is required.');
            }
            if (ticketDate == null) {
                throw new AuraHandledException('Ticket Date is required.');
            }

            FX5__Ticket__c ticket = new FX5__Ticket__c(
                Id                      = ticketId,
                Route_Info__c           = routeId,
                Assigned_To__c          = driverId,
                FX5__Ticket_Date__c     = ticketDate
            );

            update ticket;

            return [
                SELECT  Id, Name, FX5__Job__c, FX5__Job__r.Name,
                        FX5__Ticket_Date__c, Route_Info__c, Route_Info__r.Name,
                        Assigned_To__c, Assigned_To__r.Name,
                        FX5__Status__c, FX5__Status__r.Name
                FROM    FX5__Ticket__c
                WHERE   Id = :ticketId
                LIMIT 1
            ];
        } catch (DmlException e) {
            throw new AuraHandledException('Error scheduling ticket: ' + e.getDmlMessage(0));
        } catch (Exception e) {
            throw new AuraHandledException('Error scheduling ticket: ' + e.getMessage());
        }
    }

    /**
     * Unschedules a ticket – clears its Route and Driver, resets status.
     *
     * @param ticketId  FX5__Ticket__c Id
     */
    @AuraEnabled
    public static void unscheduleTicket(Id ticketId) {
        try {
            if (ticketId == null) {
                throw new AuraHandledException('Ticket ID is required.');
            }

            update new FX5__Ticket__c(
                Id             = ticketId,
                Route_Info__c  = null,
                Assigned_To__c = null
            );
        } catch (DmlException e) {
            throw new AuraHandledException('Error unscheduling ticket: ' + e.getDmlMessage(0));
        } catch (Exception e) {
            throw new AuraHandledException('Error unscheduling ticket: ' + e.getMessage());
        }
    }

    /**
     * Bulk-submits all scheduled tickets on a given date → notifies drivers.
     * Sets Status to 'Submitted'.
     *
     * @param ticketIds  List of FX5__Ticket__c Ids to submit
     */
    @AuraEnabled
    public static void submitTickets(List<Id> ticketIds) {
        // Query to get the Status lookup ID for 'Submitted'
        List<FX5__Status__c> submittedStatusList = [
            SELECT Id 
            FROM FX5__Status__c 
            WHERE Name = 'Submitted' 
            LIMIT 1
        ];
        
        if (submittedStatusList.isEmpty()) {
            throw new AuraHandledException('Submitted status not found in the system.');
        }
        
        Id submittedStatusId = submittedStatusList[0].Id;
        
        List<FX5__Ticket__c> tickets = new List<FX5__Ticket__c>();
        for (Id tid : ticketIds) {
            tickets.add(new FX5__Ticket__c(
                Id             = tid,
                FX5__Status__c = submittedStatusId
            ));
        }
        update tickets;
    }



}