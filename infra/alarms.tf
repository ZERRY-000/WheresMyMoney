# Email alerts when the API breaks: one when it starts failing (ALARM), one when it recovers (OK).
# Free tier: 10 alarms, 10 custom metrics, 1,000 SNS emails a month.

variable "alert_email" {
  description = "Address that receives alarm emails"
  type        = string
  # No default: set it in infra/terraform.tfvars (gitignored), because this repo is public.
}

# --- Where alarms send to ---

resource "aws_sns_topic" "alerts" {
  name = "wheresmymoney-alerts"
}

# AWS emails a "Confirm subscription" link after apply; nothing is delivered until it is clicked.
resource "aws_sns_topic_subscription" "alerts_email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# --- Alarm 1: the Lambda itself fails (crash, or over its 30 s timeout) ---

resource "aws_cloudwatch_metric_alarm" "api_errors" {
  alarm_name        = "wheresmymoney-api-errors"
  alarm_description = "Lambda wheresmymoney-api crashed or timed out"

  namespace   = "AWS/Lambda"
  metric_name = "Errors"
  dimensions = {
    FunctionName = aws_lambda_function.api.function_name
  }

  statistic           = "Sum"
  period              = 300 # 5 minutes
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching" # no traffic = OK, not "insufficient data"

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}

# --- Alarm 2: the API answers 5xx ---
# A 500 from Go is still a successful Lambda run (the Web Adapter returned a response), so
# Errors above never sees it. Count it from the logs instead: Echo's RequestLogger writes one
# JSON line per request with "status"; Lambda's own START/END/REPORT lines are not JSON and are skipped.

resource "aws_cloudwatch_log_metric_filter" "api_5xx" {
  name           = "api-5xx"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = "{ $.status >= 500 }"

  metric_transformation {
    name      = "Api5xx"
    namespace = "WheresMyMoney"
    value     = "1" # no default_value: quiet periods send no data, which the alarm treats as OK
  }
}

resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name        = "wheresmymoney-api-5xx"
  alarm_description = "API answered 5xx (see /aws/lambda/wheresmymoney-api)"

  namespace   = "WheresMyMoney"
  metric_name = aws_cloudwatch_log_metric_filter.api_5xx.metric_transformation[0].name

  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.alerts.arn]
  ok_actions    = [aws_sns_topic.alerts.arn]
}
