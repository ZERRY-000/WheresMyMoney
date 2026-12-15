# The image repo Lambda pulls from. Created by hand on 2026-12-09, adopted here with import.

import {
  to = aws_ecr_repository.api
  id = "wheresmymoney-api"
}

resource "aws_ecr_repository" "api" {
  name                 = "wheresmymoney-api"
  image_tag_mutability = "MUTABLE"

  encryption_configuration {
    encryption_type = "AES256" # free; KMS costs money
  }

  image_scanning_configuration {
    scan_on_push = false
  }
}

import {
  to = aws_ecr_lifecycle_policy.api
  id = "wheresmymoney-api"
}

# Keep the newest 5 images; rollback copies older ones from GHCR again.
resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "keep last 5 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 5
      }
      action = { type = "expire" }
    }]
  })
}
